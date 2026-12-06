-- NafaFlow schema verification. Read-only checks plus negative probes that run inside a transaction and are rolled back.
-- Run: sqlcmd -S .\SQLEXPRESS -E -C -I -d NafaFlow -b -i database/verification/001_verify_schema.sql
-- Exits non-zero (THROW) on the first failed expectation. Safe for the dev database and isolated test databases.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;

-- 1. Tables, columns and versions
DECLARE @expected TABLE (TableName sysname);
INSERT @expected VALUES (N'SchemaVersions'),(N'Businesses'),(N'Users'),(N'StaffMembers'),(N'Services'),(N'Customers'),
    (N'Appointments'),(N'WaitlistEntries'),(N'RecoveryCases'),(N'RecoveryOffers'),
    (N'CustomerAccounts'),(N'CustomerAccountLinks'),(N'PortalInvites');
IF EXISTS (SELECT 1 FROM @expected e WHERE OBJECT_ID(N'dbo.' + e.TableName) IS NULL)
    THROW 50001, 'A required table is missing.', 1;
IF (SELECT COUNT(*) FROM dbo.SchemaVersions WHERE ScriptName IN (N'001_create.sql', N'002_constraints_indexes.sql', N'003_business_logo.sql', N'004_customer_portal.sql', N'005_appointment_payment.sql', N'006_business_working_hours.sql', N'007_customer_active.sql', N'008_user_roles.sql')) <> 8
    THROW 50002, 'Schema versions are not recorded.', 1;
PRINT 'OK tables and schema versions';

-- 2. Required indexes (unique, filtered)
DECLARE @idx TABLE (IndexName sysname, TableName sysname, IsUnique bit, IsFiltered bit);
INSERT @idx VALUES
    (N'UX_Users_NormalizedEmail', N'Users', 1, 0),
    (N'UX_Appointments_RecoveryCaseId', N'Appointments', 1, 1),
    (N'UX_RecoveryCases_OriginalAppointmentId', N'RecoveryCases', 1, 0),
    (N'UX_RecoveryCases_ReplacementAppointmentId', N'RecoveryCases', 1, 1),
    (N'UX_RecoveryOffers_TokenHash', N'RecoveryOffers', 1, 0),
    (N'UX_RecoveryOffers_PendingPerCase', N'RecoveryOffers', 1, 1),
    (N'UX_RecoveryOffers_AcceptedPerCase', N'RecoveryOffers', 1, 1),
    (N'UX_RecoveryOffers_CaseCandidate', N'RecoveryOffers', 1, 0),
    (N'IX_Appointments_Staff', N'Appointments', 0, 0),
    (N'IX_Appointments_Customer', N'Appointments', 0, 0),
    (N'IX_WaitlistEntries_Service', N'WaitlistEntries', 0, 0),
    (N'IX_RecoveryCases_Status', N'RecoveryCases', 0, 0),
    (N'IX_RecoveryOffers_Case', N'RecoveryOffers', 0, 0),
    (N'UX_CustomerAccounts_NormalizedEmail', N'CustomerAccounts', 1, 0),
    (N'UX_CustomerAccountLinks_Customer', N'CustomerAccountLinks', 1, 0),
    (N'IX_CustomerAccountLinks_Account', N'CustomerAccountLinks', 0, 0),
    (N'UX_PortalInvites_TokenHash', N'PortalInvites', 1, 0),
    (N'IX_PortalInvites_Customer', N'PortalInvites', 0, 0);
IF EXISTS (
    SELECT 1 FROM @idx x
    LEFT JOIN sys.indexes i ON i.name = x.IndexName AND i.object_id = OBJECT_ID(N'dbo.' + x.TableName)
    WHERE i.index_id IS NULL OR i.is_unique <> x.IsUnique OR i.has_filter <> x.IsFiltered)
    THROW 50003, 'An index is missing or has the wrong uniqueness/filter.', 1;
PRINT 'OK indexes';

-- 3. Tenant-consistent composite foreign keys exist
DECLARE @fks TABLE (FkName sysname);
INSERT @fks VALUES
    (N'FK_Appointments_Customers'),(N'FK_Appointments_Services'),(N'FK_Appointments_Staff'),(N'FK_Appointments_RecoveryCases'),
    (N'FK_WaitlistEntries_Customers'),(N'FK_WaitlistEntries_Services'),(N'FK_WaitlistEntries_Staff'),
    (N'FK_RecoveryCases_OriginalAppointment'),(N'FK_RecoveryCases_ReplacementAppointment'),
    (N'FK_RecoveryOffers_Cases'),(N'FK_RecoveryOffers_Waitlist'),
    (N'FK_CustomerAccountLinks_Customers'),(N'FK_PortalInvites_Customers'),(N'FK_PortalInvites_Users');
IF EXISTS (
    SELECT 1 FROM @fks f
    WHERE NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys fk
        WHERE fk.name = f.FkName
          AND (SELECT COUNT(*) FROM sys.foreign_key_columns c WHERE c.constraint_object_id = fk.object_id) = 2))
    THROW 50004, 'An expected tenant-consistent (BusinessId, X) composite foreign key is missing.', 1;
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE delete_referential_action <> 0 OR update_referential_action <> 0)
    THROW 50005, 'No FK may cascade.', 1;
PRINT 'OK tenant foreign keys, no cascades';

-- 4. Negative probes inside a rolled-back transaction
BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @b1 uniqueidentifier = NEWID(), @b2 uniqueidentifier = NEWID();
    DECLARE @c1 uniqueidentifier = NEWID(), @s1 uniqueidentifier = NEWID(), @sv1 uniqueidentifier = NEWID();
    DECLARE @now datetimeoffset(0) = TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00');
    INSERT dbo.Businesses (Id, Name) VALUES (@b1, N'Verify One'), (@b2, N'Verify Two');
    INSERT dbo.Customers (Id, BusinessId, Name, Phone) VALUES (@c1, @b1, N'Verify Customer', N'+923001234567');
    INSERT dbo.StaffMembers (Id, BusinessId, Name) VALUES (@s1, @b1, N'Verify Staff');
    INSERT dbo.Services (Id, BusinessId, Name, DurationMinutes, Price) VALUES (@sv1, @b1, N'Verify Service', 60, 3000);

    DECLARE @failures int = 0, @probe nvarchar(100);

    -- cross-tenant reference must fail (appointment in business 2 using business 1 customer)
    SET @probe = N'cross-tenant FK';
    BEGIN TRY
        INSERT dbo.Appointments (BusinessId, CustomerId, StaffId, ServiceId, StartAtUtc, EndAtUtc, Price)
        VALUES (@b2, @c1, @s1, @sv1, DATEADD(hour, 24, @now), DATEADD(hour, 25, @now), 3000);
        SET @failures += 1; PRINT 'FAIL cross-tenant insert was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- valid appointment, then constraint probes
    DECLARE @a1 uniqueidentifier = NEWID();
    INSERT dbo.Appointments (Id, BusinessId, CustomerId, StaffId, ServiceId, StartAtUtc, EndAtUtc, Price)
    VALUES (@a1, @b1, @c1, @s1, @sv1, DATEADD(hour, 24, @now), DATEADD(hour, 25, @now), 3000);

    SET @probe = N'reversed time range';
    BEGIN TRY
        INSERT dbo.Appointments (BusinessId, CustomerId, StaffId, ServiceId, StartAtUtc, EndAtUtc, Price)
        VALUES (@b1, @c1, @s1, @sv1, DATEADD(hour, 30, @now), DATEADD(hour, 29, @now), 3000);
        SET @failures += 1; PRINT 'FAIL reversed range accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'invalid status';
    BEGIN TRY
        INSERT dbo.Appointments (BusinessId, CustomerId, StaffId, ServiceId, StartAtUtc, EndAtUtc, Price, Status)
        VALUES (@b1, @c1, @s1, @sv1, DATEADD(hour, 40, @now), DATEADD(hour, 41, @now), 3000, N'bogus');
        SET @failures += 1; PRINT 'FAIL invalid status accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'customer without contact';
    BEGIN TRY
        INSERT dbo.Customers (BusinessId, Name) VALUES (@b1, N'No Contact');
        SET @failures += 1; PRINT 'FAIL contactless customer accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'service duration out of range';
    BEGIN TRY
        INSERT dbo.Services (BusinessId, Name, DurationMinutes, Price) VALUES (@b1, N'Too Short', 5, 100);
        SET @failures += 1; PRINT 'FAIL out-of-range duration accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- one case per original, one pending and one accepted offer per case
    DECLARE @case uniqueidentifier = NEWID(), @w1 uniqueidentifier = NEWID(), @w2 uniqueidentifier = NEWID();
    UPDATE dbo.Appointments SET Status = N'cancelled', CancelledAtUtc = @now WHERE Id = @a1;
    INSERT dbo.RecoveryCases (Id, BusinessId, OriginalAppointmentId) VALUES (@case, @b1, @a1);
    SET @probe = N'second case for one original';
    BEGIN TRY
        INSERT dbo.RecoveryCases (BusinessId, OriginalAppointmentId) VALUES (@b1, @a1);
        SET @failures += 1; PRINT 'FAIL duplicate case accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    INSERT dbo.WaitlistEntries (Id, BusinessId, CustomerId, ServiceId, AvailableFromUtc, AvailableToUtc, ConsentToContact)
    VALUES (@w1, @b1, @c1, @sv1, DATEADD(hour, 20, @now), DATEADD(hour, 28, @now), 1),
           (@w2, @b1, @c1, @sv1, DATEADD(hour, 20, @now), DATEADD(hour, 28, @now), 1);
    INSERT dbo.RecoveryOffers (BusinessId, RecoveryCaseId, WaitlistEntryId, TokenHash, Score, ExpiresAtUtc)
    VALUES (@b1, @case, @w1, HASHBYTES('SHA2_256', N'probe-1'), 90, DATEADD(minute, 15, @now));
    SET @probe = N'second pending offer';
    BEGIN TRY
        INSERT dbo.RecoveryOffers (BusinessId, RecoveryCaseId, WaitlistEntryId, TokenHash, Score, ExpiresAtUtc)
        VALUES (@b1, @case, @w2, HASHBYTES('SHA2_256', N'probe-2'), 70, DATEADD(minute, 15, @now));
        SET @failures += 1; PRINT 'FAIL second pending offer accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;
    SET @probe = N'duplicate token hash';
    BEGIN TRY
        INSERT dbo.RecoveryOffers (BusinessId, RecoveryCaseId, WaitlistEntryId, TokenHash, Score, Status, ExpiresAtUtc)
        VALUES (@b1, @case, @w2, HASHBYTES('SHA2_256', N'probe-1'), 70, N'declined', DATEADD(minute, 15, @now));
        SET @failures += 1; PRINT 'FAIL duplicate token hash accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- customer portal: accounts, tenant-consistent links, single-use invites
    DECLARE @acc1 uniqueidentifier = NEWID(), @acc2 uniqueidentifier = NEWID(), @u2 uniqueidentifier = NEWID(), @c2 uniqueidentifier = NEWID();
    INSERT dbo.CustomerAccounts (Id, Email, NormalizedEmail, PasswordHash) VALUES (@acc1, N'portal@example.test', N'PORTAL@EXAMPLE.TEST', N'x'), (@acc2, N'other@example.test', N'OTHER@EXAMPLE.TEST', N'x');
    INSERT dbo.Customers (Id, BusinessId, Name, Phone) VALUES (@c2, @b2, N'Verify Customer Two', N'+923001234568');
    INSERT dbo.Users (Id, BusinessId, Name, Email, NormalizedEmail, PasswordHash, Role) VALUES (@u2, @b2, N'Verify User Two', N'u2@example.test', N'U2@EXAMPLE.TEST', N'x', N'owner');
    SET @probe = N'link to a different tenant customer';
    BEGIN TRY
        INSERT dbo.CustomerAccountLinks (AccountId, BusinessId, CustomerId) VALUES (@acc2, @b2, @c1);
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;
    INSERT dbo.CustomerAccountLinks (AccountId, BusinessId, CustomerId) VALUES (@acc1, @b1, @c1);

    SET @probe = N'duplicate account email';
    BEGIN TRY
        INSERT dbo.CustomerAccounts (Email, NormalizedEmail, PasswordHash) VALUES (N'portal@example.test', N'PORTAL@EXAMPLE.TEST', N'x');
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'second account for one customer';
    BEGIN TRY
        INSERT dbo.CustomerAccountLinks (AccountId, BusinessId, CustomerId) VALUES (@acc2, @b1, @c1);
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'link to a missing account';
    BEGIN TRY
        INSERT dbo.CustomerAccountLinks (AccountId, BusinessId, CustomerId) VALUES (NEWID(), @b2, @c2);
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    INSERT dbo.PortalInvites (BusinessId, CustomerId, CreatedByUserId, TokenHash, ExpiresAtUtc) VALUES (@b2, @c2, @u2, HASHBYTES('SHA2_256', N'portal-1'), DATEADD(hour, 72, @now));

    SET @probe = N'duplicate invite token hash';
    BEGIN TRY
        INSERT dbo.PortalInvites (BusinessId, CustomerId, CreatedByUserId, TokenHash, ExpiresAtUtc) VALUES (@b2, @c2, @u2, HASHBYTES('SHA2_256', N'portal-1'), DATEADD(hour, 72, @now));
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'invite for a different tenant customer';
    BEGIN TRY
        INSERT dbo.PortalInvites (BusinessId, CustomerId, CreatedByUserId, TokenHash, ExpiresAtUtc) VALUES (@b1, @c2, @u2, HASHBYTES('SHA2_256', N'portal-2'), DATEADD(hour, 72, @now));
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'invite created by a different tenant user';
    BEGIN TRY
        INSERT dbo.PortalInvites (BusinessId, CustomerId, CreatedByUserId, TokenHash, ExpiresAtUtc) VALUES (@b1, @c1, @u2, HASHBYTES('SHA2_256', N'portal-3'), DATEADD(hour, 72, @now));
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'invite with a non-UTC expiry';
    BEGIN TRY
        INSERT dbo.PortalInvites (BusinessId, CustomerId, CreatedByUserId, TokenHash, ExpiresAtUtc) VALUES (@b2, @c2, @u2, HASHBYTES('SHA2_256', N'portal-4'), SWITCHOFFSET(DATEADD(hour, 72, @now), '+05:00'));
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'invite marked used without an account';
    BEGIN TRY
        INSERT dbo.PortalInvites (BusinessId, CustomerId, CreatedByUserId, TokenHash, ExpiresAtUtc, UsedAtUtc) VALUES (@b2, @c2, @u2, HASHBYTES('SHA2_256', N'portal-5'), DATEADD(hour, 72, @now), @now);
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() IN (547, 2601, 2627) PRINT 'OK ' + @probe + ' rejected (error ' + CAST(ERROR_NUMBER() AS varchar(10)) + ')'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    IF @failures > 0 THROW 50010, 'One or more negative probes were accepted by the schema.', 1;
    PRINT 'OK negative probes';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;   -- nothing from the probes is kept
PRINT 'Schema verification passed.';
