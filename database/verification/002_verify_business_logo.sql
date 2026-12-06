-- NafaFlow business logo verification (script 003_business_logo.sql). Read-only checks plus negative probes that run
-- inside a transaction and are rolled back. Run after 001_verify_schema.sql (Run-Verification.ps1 runs both in name order).
-- Exits non-zero (THROW) on the first failed expectation. Safe for the dev database and isolated test databases.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;

IF OBJECT_ID(N'dbo.BusinessLogos') IS NULL THROW 50101, 'dbo.BusinessLogos is missing.', 1;
IF NOT EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = N'003_business_logo.sql')
    THROW 50102, '003_business_logo.sql is not recorded in SchemaVersions.', 1;

-- shape: primary key on BusinessId, a single non-cascading FK to Businesses, the four named CHECK constraints
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints k JOIN sys.index_columns ic ON ic.object_id = k.parent_object_id AND ic.index_id = k.unique_index_id
               JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
               WHERE k.name = N'PK_BusinessLogos' AND k.parent_object_id = OBJECT_ID(N'dbo.BusinessLogos') AND c.name = N'BusinessId')
    THROW 50103, 'PK_BusinessLogos must be on BusinessId.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = N'FK_BusinessLogos_Businesses' AND referenced_object_id = OBJECT_ID(N'dbo.Businesses')
               AND delete_referential_action = 0 AND update_referential_action = 0)
    THROW 50104, 'FK_BusinessLogos_Businesses is missing or cascades.', 1;
IF (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.BusinessLogos')
    AND name IN (N'CK_BusinessLogos_ContentType', N'CK_BusinessLogos_Data', N'CK_BusinessLogos_Sha256', N'CK_BusinessLogos_UtcUpdated')) <> 4
    THROW 50105, 'A BusinessLogos check constraint is missing.', 1;
IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE delete_referential_action <> 0 OR update_referential_action <> 0)
    THROW 50106, 'No FK may cascade.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.BusinessLogos') AND name = N'Sha256' AND max_length = 32 AND TYPE_NAME(user_type_id) = N'binary')
    THROW 50107, 'Sha256 must be binary(32).', 1;
PRINT 'OK business logo table shape';

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @b1 uniqueidentifier = NEWID(), @b2 uniqueidentifier = NEWID(), @failures int = 0, @probe nvarchar(100);
    INSERT dbo.Businesses (Id, Name) VALUES (@b1, N'Logo Verify One'), (@b2, N'Logo Verify Two');

    -- a valid logo is accepted (the bytes are synthetic, the database only checks type, size and hash)
    DECLARE @tiny varbinary(max) = 0x89504E470D0A1A0A0000000D49484452;
    INSERT dbo.BusinessLogos (BusinessId, ContentType, Data, Sha256) VALUES (@b1, N'image/png', @tiny, HASHBYTES('SHA2_256', @tiny));
    PRINT 'OK valid logo stored';

    -- exactly the maximum size is accepted
    DECLARE @max varbinary(max) = CAST(REPLICATE(CAST(0x41 AS varbinary(max)), 524288) AS varbinary(max));
    INSERT dbo.BusinessLogos (BusinessId, ContentType, Data, Sha256) VALUES (@b2, N'image/webp', @max, HASHBYTES('SHA2_256', @max));
    IF (SELECT DATALENGTH(Data) FROM dbo.BusinessLogos WHERE BusinessId = @b2) <> 524288 THROW 50110, 'The 512 KB boundary logo was not stored intact.', 1;
    PRINT 'OK logo of exactly 524288 bytes stored';

    -- oversized data (hash matches so only the size rule can reject it)
    SET @probe = N'oversized logo';
    DECLARE @big varbinary(max) = CAST(REPLICATE(CAST(0x41 AS varbinary(max)), 524289) AS varbinary(max));
    BEGIN TRY
        UPDATE dbo.BusinessLogos SET Data = @big, Sha256 = HASHBYTES('SHA2_256', @big) WHERE BusinessId = @b1;
        SET @failures += 1; PRINT 'FAIL oversized logo accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_BusinessLogos_Data%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_BusinessLogos_Data)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    SET @probe = N'empty logo';
    BEGIN TRY
        UPDATE dbo.BusinessLogos SET Data = 0x, Sha256 = HASHBYTES('SHA2_256', 0x) WHERE BusinessId = @b1;
        SET @failures += 1; PRINT 'FAIL empty logo accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_BusinessLogos_Data%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_BusinessLogos_Data)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- content types: SVG and GIF and anything else are rejected, case matters (the API always writes the canonical value)
    DECLARE @types TABLE (T nvarchar(32));
    INSERT @types VALUES (N'image/svg+xml'), (N'image/gif'), (N'text/html'), (N''), (N'application/octet-stream');
    DECLARE @t nvarchar(32);
    DECLARE cur CURSOR LOCAL FAST_FORWARD FOR SELECT T FROM @types;
    OPEN cur; FETCH NEXT FROM cur INTO @t;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @probe = N'content type ''' + @t + N'''';
        BEGIN TRY
            UPDATE dbo.BusinessLogos SET ContentType = @t WHERE BusinessId = @b1;
            SET @failures += 1; PRINT 'FAIL ' + @probe + ' accepted';
        END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_BusinessLogos_ContentType%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_BusinessLogos_ContentType)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;
        FETCH NEXT FROM cur INTO @t;
    END
    CLOSE cur; DEALLOCATE cur;

    -- the stored hash must describe the stored bytes
    SET @probe = N'hash that does not match the data';
    BEGIN TRY
        UPDATE dbo.BusinessLogos SET Sha256 = HASHBYTES('SHA2_256', N'something else') WHERE BusinessId = @b1;
        SET @failures += 1; PRINT 'FAIL mismatched hash accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_BusinessLogos_Sha256%' PRINT 'OK ' + @probe + ' rejected (error 547, CK_BusinessLogos_Sha256)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- a logo for a business that does not exist
    SET @probe = N'logo for an unknown business';
    BEGIN TRY
        INSERT dbo.BusinessLogos (BusinessId, ContentType, Data, Sha256) VALUES (NEWID(), N'image/png', @tiny, HASHBYTES('SHA2_256', @tiny));
        SET @failures += 1; PRINT 'FAIL orphan logo accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%FK_BusinessLogos_Businesses%' PRINT 'OK ' + @probe + ' rejected (error 547, FK_BusinessLogos_Businesses)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- one logo per business
    SET @probe = N'second logo row for one business';
    BEGIN TRY
        INSERT dbo.BusinessLogos (BusinessId, ContentType, Data, Sha256) VALUES (@b1, N'image/png', @tiny, HASHBYTES('SHA2_256', @tiny));
        SET @failures += 1; PRINT 'FAIL duplicate logo row accepted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 2627 PRINT 'OK ' + @probe + ' rejected (error 2627, PK_BusinessLogos)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- no cascade: a business that still has a logo cannot be deleted
    SET @probe = N'deleting a business that has a logo';
    BEGIN TRY
        DELETE dbo.Businesses WHERE Id = @b1;
        SET @failures += 1; PRINT 'FAIL business with logo was deleted';
    END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 PRINT 'OK ' + @probe + ' rejected (error 547)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;

    -- the default timestamp is UTC
    IF (SELECT DATEPART(TZOFFSET, UpdatedAtUtc) FROM dbo.BusinessLogos WHERE BusinessId = @b1) <> 0
        THROW 50111, 'UpdatedAtUtc default must be at offset +00:00.', 1;

    IF @failures > 0 THROW 50112, 'One or more logo negative probes were accepted by the schema.', 1;
    PRINT 'OK logo negative probes';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;   -- nothing from the probes is kept
PRINT 'Business logo verification passed.';
