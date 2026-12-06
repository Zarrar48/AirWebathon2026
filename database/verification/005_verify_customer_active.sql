-- NafaFlow customer active status verification (script 007_customer_active.sql): shape and defaults, rolled back.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;

IF NOT EXISTS (SELECT 1 FROM dbo.SchemaVersions WHERE ScriptName = N'007_customer_active.sql')
    THROW 50501, '007_customer_active.sql is not recorded in SchemaVersions.', 1;
IF (SELECT COUNT(*) FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Customers') AND name = N'IsActive' AND is_nullable = 0 AND TYPE_NAME(user_type_id) = N'bit') <> 1
    THROW 50502, 'Customers.IsActive must be bit NOT NULL.', 1;
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Customers') AND name = N'DF_Customers_IsActive' AND definition IN (N'((1))', N'(1)'))
    THROW 50503, 'Customers.IsActive must default to 1 (active).', 1;
PRINT 'OK Customers.IsActive column and default';

BEGIN TRANSACTION;
BEGIN TRY
    DECLARE @b uniqueidentifier = NEWID(), @c uniqueidentifier = NEWID();
    INSERT dbo.Businesses (Id, Name) VALUES (@b, N'Customer Active Verify');
    INSERT dbo.Customers (Id, BusinessId, Name, Phone) VALUES (@c, @b, N'Verify Customer', N'+923000000999');
    IF NOT EXISTS (SELECT 1 FROM dbo.Customers WHERE Id = @c AND IsActive = 1)
        THROW 50504, 'A new customer must be active by default.', 1;
    PRINT 'OK a new customer is active by default';

    UPDATE dbo.Customers SET IsActive = 0 WHERE Id = @c;
    UPDATE dbo.Customers SET IsActive = 1 WHERE Id = @c;
    PRINT 'OK a customer can be deactivated and reactivated';

    DECLARE @failed bit = 0;
    BEGIN TRY UPDATE dbo.Customers SET IsActive = NULL WHERE Id = @c; END TRY
    BEGIN CATCH IF ERROR_NUMBER() = 515 SET @failed = 1; END CATCH;
    IF @failed = 0 THROW 50505, 'A NULL IsActive was accepted.', 1;
    PRINT 'OK NULL IsActive rejected (error 515)';
END TRY
BEGIN CATCH
    IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
PRINT 'Customer active status verification passed.';
