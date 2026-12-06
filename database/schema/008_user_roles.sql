-- NafaFlow schema v8 - a third login role. Users.Role was owner | staff; it becomes owner | manager | staff. Existing rows are unchanged.
-- owner = the business admin (users, settings), manager = also edits services and the team roster, staff = day-to-day work.
-- What each role may do is enforced by the API; the CHECK only keeps the stored value inside the known set. Forward-only.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

ALTER TABLE dbo.Users DROP CONSTRAINT CK_Users_Role;
ALTER TABLE dbo.Users ADD CONSTRAINT CK_Users_Role CHECK (Role IN (N'owner', N'manager', N'staff'));

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'008_user_roles.sql');
COMMIT TRANSACTION;
