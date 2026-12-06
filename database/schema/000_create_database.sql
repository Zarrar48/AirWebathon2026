-- NafaFlow database bootstrap. Non-destructive: creates the database only when absent.
-- Run in sqlcmd with -v DbName=NafaFlow (or NafaFlow_Test_<runId> for isolated test databases).
SET NOCOUNT ON;
IF DB_ID(N'$(DbName)') IS NULL
BEGIN
    EXEC(N'CREATE DATABASE [$(DbName)]');
    PRINT N'Created database $(DbName)';
END
ELSE
    PRINT N'Database $(DbName) already exists - left untouched';
