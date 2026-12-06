-- NafaFlow schema v7 - customer active / inactive status. Every existing customer stays active (DEFAULT 1). An inactive customer
-- keeps all history (appointments, waitlist, recovery cases) but cannot be booked, put on a waitlist, offered a recovered slot or
-- invited to / shown in the customer portal. The rules live in the application; the column is the single source of truth. Forward-only.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

ALTER TABLE dbo.Customers ADD
    IsActive bit NOT NULL CONSTRAINT DF_Customers_IsActive DEFAULT (1);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'007_customer_active.sql');
COMMIT TRANSACTION;
