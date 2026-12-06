-- NafaFlow schema v5 - appointment payment status ("marked paid" / unpaid).
-- Records what staff say happened at the counter. There is no payment processing, no card data and no amount column
-- other than the existing Price snapshot. Forward-only: applied scripts are never edited.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- Existing rows become 'unpaid' through the default. One ALTER so the table CHECKs can reference the new columns.
ALTER TABLE dbo.Appointments ADD
    PaymentStatus nvarchar(10)      NOT NULL CONSTRAINT DF_Appointments_PaymentStatus DEFAULT (N'unpaid'),
    PaidAtUtc     datetimeoffset(0) NULL,
    CONSTRAINT CK_Appointments_PaymentStatus CHECK (PaymentStatus IN (N'unpaid', N'paid')),
    -- a paid appointment always has a paid timestamp, an unpaid one never does
    CONSTRAINT CK_Appointments_PaidState CHECK ((PaymentStatus = N'paid' AND PaidAtUtc IS NOT NULL) OR (PaymentStatus = N'unpaid' AND PaidAtUtc IS NULL)),
    CONSTRAINT CK_Appointments_UtcPaid CHECK (PaidAtUtc IS NULL OR DATEPART(TZOFFSET, PaidAtUtc) = 0);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'005_appointment_payment.sql');
COMMIT TRANSACTION;
