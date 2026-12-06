-- NafaFlow schema v6 - per-business working hours. One daily window in the business's own (PKT) wall-clock time, stored as
-- minutes since local midnight. The defaults are the previously hard-coded 09:00-21:00, so every existing business is unchanged.
-- New bookings must fit the window; existing appointments are never touched when a window changes. Forward-only.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

ALTER TABLE dbo.Businesses ADD
    WorkStartMinute smallint NOT NULL CONSTRAINT DF_Businesses_WorkStartMinute DEFAULT (540),
    WorkEndMinute   smallint NOT NULL CONSTRAINT DF_Businesses_WorkEndMinute DEFAULT (1260),
    CONSTRAINT CK_Businesses_WorkMinutes CHECK (WorkStartMinute BETWEEN 0 AND 1380 AND WorkEndMinute BETWEEN 60 AND 1440),
    -- quarter-hour steps, and at least one hour open
    CONSTRAINT CK_Businesses_WorkWindow CHECK (WorkEndMinute - WorkStartMinute >= 60 AND WorkStartMinute % 15 = 0 AND WorkEndMinute % 15 = 0);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'006_business_working_hours.sql');
COMMIT TRANSACTION;
