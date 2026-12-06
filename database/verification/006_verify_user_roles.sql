-- NafaFlow user roles verification (script 008_user_roles.sql): the allowed role set, rolled back.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;

IF NOT EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = N'008_user_roles.sql')
    THROW 50601, '008_user_roles.sql is not recorded in SchemaVersions.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Users') AND name = N'CK_Users_Role' AND definition LIKE N'%manager%' AND is_not_trusted = 0)
    THROW 50602, 'CK_Users_Role must allow owner, manager and staff and be trusted.', 1;
PRINT 'OK CK_Users_Role allows manager';

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @b uniqueidentifier = NEWID(), @failed bit = 0, @stamp nvarchar(20) = REPLACE(CONVERT(nvarchar(36), NEWID()), N'-', N'');
    INSERT dbo.Businesses (Id, Name) VALUES (@b, N'User Roles Verify');
    INSERT dbo.Users (Id, BusinessId, Name, Email, NormalizedEmail, PasswordHash, Role) VALUES
        (NEWID(), @b, N'Role Owner',   N'o-' + @stamp + N'@example.test', N'O-' + @stamp + N'@EXAMPLE.TEST', N'x', N'owner'),
        (NEWID(), @b, N'Role Manager', N'm-' + @stamp + N'@example.test', N'M-' + @stamp + N'@EXAMPLE.TEST', N'x', N'manager'),
        (NEWID(), @b, N'Role Staff',   N's-' + @stamp + N'@example.test', N'S-' + @stamp + N'@EXAMPLE.TEST', N'x', N'staff');
    PRINT 'OK owner, manager and staff accepted';

    BEGIN TRY
        INSERT dbo.Users (Id, BusinessId, Name, Email, NormalizedEmail, PasswordHash, Role)
        VALUES (NEWID(), @b, N'Role Admin', N'a-' + @stamp + N'@example.test', N'A-' + @stamp + N'@EXAMPLE.TEST', N'x', N'admin');
    END TRY
    BEGIN CATCH IF ERROR_NUMBER() = 547 AND ERROR_MESSAGE() LIKE N'%CK_Users_Role%' SET @failed = 1; END CATCH;
    IF @failed = 0 THROW 50603, 'An unknown role (admin) was accepted.', 1;
    PRINT 'OK unknown role rejected (error 547, CK_Users_Role)';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
PRINT 'User roles verification passed.';
