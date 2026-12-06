-- NafaFlow working hours verification (script 006_business_working_hours.sql): shape, defaults and rolled-back negative probes.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;

IF NOT EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = N'006_business_working_hours.sql')
    THROW 50401, '006_business_working_hours.sql is not recorded in SchemaVersions.', 1;
IF (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Businesses') AND name IN (N'WorkStartMinute', N'WorkEndMinute') AND is_nullable = 0 AND TYPE_NAME(user_type_id) = N'smallint') <> 2
    THROW 50402, 'Businesses.WorkStartMinute and WorkEndMinute must be smallint NOT NULL.', 1;
IF (SELECT COUNT(*) FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Businesses') AND name IN (N'CK_Businesses_WorkMinutes', N'CK_Businesses_WorkWindow')) <> 2
    THROW 50403, 'A Businesses working-hours check constraint is missing.', 1;
PRINT 'OK working hours columns and constraints';

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @b1 uniqueidentifier = NEWID(), @failures int = 0, @probe nvarchar(100);
    INSERT dbo.Businesses (Id, Name) VALUES (@b1, N'Hours Verify One');
    IF NOT EXISTS (SELECT 1 FROM dbo.Businesses WHERE Id = @b1 AND WorkStartMinute = 540 AND WorkEndMinute = 1260)
        THROW 50404, 'A new business must default to 09:00-21:00.', 1;
    PRINT 'OK default window is 09:00-21:00';

    UPDATE dbo.Businesses SET WorkStartMinute = 0, WorkEndMinute = 1440 WHERE Id = @b1;
    UPDATE dbo.Businesses SET WorkStartMinute = 1380, WorkEndMinute = 1440 WHERE Id = @b1;
    UPDATE dbo.Businesses SET WorkStartMinute = 600, WorkEndMinute = 1080 WHERE Id = @b1;
    PRINT 'OK widest, narrowest (one hour) and an ordinary window accepted';

    DECLARE @cases TABLE (Label nvarchar(60), S int, E int);
    INSERT @cases VALUES (N'end before start', 900, 600), (N'end equals start', 600, 600), (N'window under one hour', 600, 645),
        (N'negative start', -15, 600), (N'end past midnight', 600, 1455), (N'start not a quarter hour', 605, 1000),
        (N'end not a quarter hour', 600, 1010), (N'start at 24:00', 1440, 1440), (N'zero-length at midnight', 0, 0);
    DECLARE @label nvarchar(60), @s int, @e int;
    DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT Label, S, E FROM @cases;
    OPEN c; FETCH NEXT FROM c INTO @label, @s, @e;
    WHILE @@FETCH_STATUS = 0
    BEGIN
        SET @probe = @label;
        BEGIN TRY
            UPDATE dbo.Businesses SET WorkStartMinute = @s, WorkEndMinute = @e WHERE Id = @b1;
            SET @failures += 1; PRINT 'FAIL ' + @probe + ' was accepted';
        END TRY BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_Businesses_Work%' PRINT 'OK ' + @probe + ' rejected (error 547)'; ELSE BEGIN SET @failures += 1; PRINT 'FAIL ' + @probe + ' failed for another reason: ' + ERROR_MESSAGE(); END END CATCH;
        FETCH NEXT FROM c INTO @label, @s, @e;
    END
    CLOSE c; DEALLOCATE c;

    IF @failures > 0 THROW 50410, 'One or more working-hours negative probes were accepted by the schema.', 1;
    PRINT 'OK negative probes';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
PRINT 'Business working hours verification passed.';
