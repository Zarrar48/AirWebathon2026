-- NafaFlow appointment payment verification (script 005_appointment_payment.sql). Shape checks plus negative probes that run
-- inside a transaction and are rolled back. Exits non-zero (THROW) on the first failed expectation.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;

IF NOT EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = N'005_appointment_payment.sql')
    THROW 50301, '005_appointment_payment.sql is not recorded in SchemaVersions.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Appointments') AND name = N'PaymentStatus' AND is_nullable = 0 AND max_length = 20)
    THROW 50302, 'Appointments.PaymentStatus must be nvarchar(10) NOT NULL.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Appointments') AND name = N'PaidAtUtc' AND is_nullable = 1 AND TYPE_NAME(user_type_id) = N'datetimeoffset' AND scale = 0)
    THROW 50303, 'Appointments.PaidAtUtc must be datetimeoffset(0) NULL.', 1;
IF (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Appointments')
    AND name IN (N'CK_Appointments_PaymentStatus', N'CK_Appointments_PaidState', N'CK_Appointments_UtcPaid')) <> 3
    THROW 50304, 'An Appointments payment check constraint is missing.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Appointments') AND name = N'DF_Appointments_PaymentStatus' AND definition LIKE N'%unpaid%')
    THROW 50305, 'PaymentStatus must default to unpaid.', 1;
PRINT 'OK payment columns and constraints';

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @b1 uniqueidentifier = NEWID(), @c1 uniqueidentifier = NEWID(), @s1 uniqueidentifier = NEWID(), @sv1 uniqueidentifier = NEWID(),
            @a1 uniqueidentifier = NEWID(), @failures int = 0, @probe nvarchar(100);
    DECLARE @start datetimeoffset(0) = DATEADD(day, 30, TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00'));
    DECLARE @now datetimeoffset(0) = TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00');
    INSERT dbo.Businesses (Id, Name) VALUES (@b1, N'Payment Verify One');
    INSERT dbo.Customers (Id, BusinessId, Name, Phone) VALUES (@c1, @b1, N'Pay Customer', N'+923001234568');
    INSERT dbo.StaffMembers (Id, BusinessId, Name) VALUES (@s1, @b1, N'Pay Staff');
    INSERT dbo.Services (Id, BusinessId, Name, DurationMinutes, Price) VALUES (@sv1, @b1, N'Pay Service', 60, 3000);

    -- a new appointment is unpaid without anyone saying so
    INSERT dbo.Appointments (Id, BusinessId, CustomerId, StaffId, ServiceId, StartAtUtc, EndAtUtc, Price)
        VALUES (@a1, @b1, @c1, @s1, @sv1, @start, DATEADD(hour, 1, @start), 3000);
    IF (SELECT PaymentStatus FROM dbo.Appointments WHERE Id = @a1) <> N'unpaid' OR (SELECT PaidAtUtc FROM dbo.Appointments WHERE Id = @a1) IS NOT NULL
        THROW 50306, 'A new appointment must be unpaid with no paid timestamp.', 1;
    PRINT 'OK default is unpaid';

    -- the valid transitions
    UPDATE dbo.Appointments SET PaymentStatus = N'paid', PaidAtUtc = @now WHERE Id = @a1;
    UPDATE dbo.Appointments SET PaymentStatus = N'unpaid', PaidAtUtc = NULL WHERE Id = @a1;
    PRINT 'OK paid and back to unpaid';

    SET @probe = N'unknown payment status';
    BEGIN TRY
        UPDATE dbo.Appointments SET PaymentStatus = N'refunded' WHERE Id = @a1;
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_Appointments_PaymentStatus%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_Appointments_PaymentStatus)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'capitalised status (the API writes lowercase only)';
    BEGIN TRY
        UPDATE dbo.Appointments SET PaymentStatus = N'Paid', PaidAtUtc = @now WHERE Id = @a1;
        -- default collation is case-insensitive, so this may pass; only a failure for another reason is a problem
        PRINT 'INFO ' + @probe + ' accepted by a case-insensitive collation';
        UPDATE dbo.Appointments SET PaymentStatus = N'unpaid', PaidAtUtc = NULL WHERE Id = @a1;
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 PRINT 'OK ' + @probe + ' rejected (error 547)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'paid without a paid timestamp';
    BEGIN TRY
        UPDATE dbo.Appointments SET PaymentStatus = N'paid', PaidAtUtc = NULL WHERE Id = @a1;
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_Appointments_PaidState%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_Appointments_PaidState)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'unpaid with a paid timestamp';
    BEGIN TRY
        UPDATE dbo.Appointments SET PaymentStatus = N'unpaid', PaidAtUtc = @now WHERE Id = @a1;
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_Appointments_PaidState%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_Appointments_PaidState)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'paid timestamp with a non-UTC offset';
    BEGIN TRY
        UPDATE dbo.Appointments SET PaymentStatus = N'paid', PaidAtUtc = SWITCHOFFSET(@now, '+05:00') WHERE Id = @a1;
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_Appointments_UtcPaid%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_Appointments_UtcPaid)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'null payment status';
    BEGIN TRY
        UPDATE dbo.Appointments SET PaymentStatus = NULL WHERE Id = @a1;
        SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 515 PRINT 'OK ' + @probe + ' rejected (error 515)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    IF @failures > 0 THROW 50310, 'One or more payment negative probes were accepted by the schema.', 1;
    PRINT 'OK negative probes';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;   -- nothing from the probes is kept
PRINT 'Appointment payment verification passed.';
