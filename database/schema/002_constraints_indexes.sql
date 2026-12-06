-- NafaFlow schema v1 - tenant-consistent foreign keys, unique and filtered indexes.
-- Composite FKs (BusinessId, X) make cross-tenant references impossible at the database level.
-- The Appointments <-> RecoveryCases circular FK is added with ALTER after both tables exist.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

-- Tenant keys: (BusinessId, Id) unique on every tenant table
ALTER TABLE dbo.Users          ADD CONSTRAINT UQ_Users_Tenant          UNIQUE (BusinessId, Id);
ALTER TABLE dbo.StaffMembers   ADD CONSTRAINT UQ_StaffMembers_Tenant   UNIQUE (BusinessId, Id);
ALTER TABLE dbo.Services       ADD CONSTRAINT UQ_Services_Tenant       UNIQUE (BusinessId, Id);
ALTER TABLE dbo.Customers      ADD CONSTRAINT UQ_Customers_Tenant      UNIQUE (BusinessId, Id);
ALTER TABLE dbo.Appointments   ADD CONSTRAINT UQ_Appointments_Tenant   UNIQUE (BusinessId, Id);
ALTER TABLE dbo.WaitlistEntries ADD CONSTRAINT UQ_WaitlistEntries_Tenant UNIQUE (BusinessId, Id);
ALTER TABLE dbo.RecoveryCases  ADD CONSTRAINT UQ_RecoveryCases_Tenant  UNIQUE (BusinessId, Id);
ALTER TABLE dbo.RecoveryOffers ADD CONSTRAINT UQ_RecoveryOffers_Tenant UNIQUE (BusinessId, Id);

-- Business ownership
ALTER TABLE dbo.Users           ADD CONSTRAINT FK_Users_Businesses           FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.StaffMembers    ADD CONSTRAINT FK_StaffMembers_Businesses    FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.Services        ADD CONSTRAINT FK_Services_Businesses        FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.Customers       ADD CONSTRAINT FK_Customers_Businesses       FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.Appointments    ADD CONSTRAINT FK_Appointments_Businesses    FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.WaitlistEntries ADD CONSTRAINT FK_WaitlistEntries_Businesses FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.RecoveryCases   ADD CONSTRAINT FK_RecoveryCases_Businesses   FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);
ALTER TABLE dbo.RecoveryOffers  ADD CONSTRAINT FK_RecoveryOffers_Businesses  FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id);

-- Appointments: tenant-consistent references
ALTER TABLE dbo.Appointments ADD CONSTRAINT FK_Appointments_Customers FOREIGN KEY (BusinessId, CustomerId) REFERENCES dbo.Customers (BusinessId, Id);
ALTER TABLE dbo.Appointments ADD CONSTRAINT FK_Appointments_Staff     FOREIGN KEY (BusinessId, StaffId)    REFERENCES dbo.StaffMembers (BusinessId, Id);
ALTER TABLE dbo.Appointments ADD CONSTRAINT FK_Appointments_Services  FOREIGN KEY (BusinessId, ServiceId)  REFERENCES dbo.Services (BusinessId, Id);

-- Waitlist: tenant-consistent references (PreferredStaffId is nullable; a NULL skips the check)
ALTER TABLE dbo.WaitlistEntries ADD CONSTRAINT FK_WaitlistEntries_Customers FOREIGN KEY (BusinessId, CustomerId)       REFERENCES dbo.Customers (BusinessId, Id);
ALTER TABLE dbo.WaitlistEntries ADD CONSTRAINT FK_WaitlistEntries_Services  FOREIGN KEY (BusinessId, ServiceId)        REFERENCES dbo.Services (BusinessId, Id);
ALTER TABLE dbo.WaitlistEntries ADD CONSTRAINT FK_WaitlistEntries_Staff     FOREIGN KEY (BusinessId, PreferredStaffId) REFERENCES dbo.StaffMembers (BusinessId, Id);

-- Recovery cases and offers
ALTER TABLE dbo.RecoveryCases  ADD CONSTRAINT FK_RecoveryCases_OriginalAppointment    FOREIGN KEY (BusinessId, OriginalAppointmentId)    REFERENCES dbo.Appointments (BusinessId, Id);
ALTER TABLE dbo.RecoveryCases  ADD CONSTRAINT FK_RecoveryCases_ReplacementAppointment FOREIGN KEY (BusinessId, ReplacementAppointmentId) REFERENCES dbo.Appointments (BusinessId, Id);
ALTER TABLE dbo.Appointments   ADD CONSTRAINT FK_Appointments_RecoveryCases           FOREIGN KEY (BusinessId, RecoveryCaseId)           REFERENCES dbo.RecoveryCases (BusinessId, Id);
ALTER TABLE dbo.RecoveryOffers ADD CONSTRAINT FK_RecoveryOffers_Cases                 FOREIGN KEY (BusinessId, RecoveryCaseId)           REFERENCES dbo.RecoveryCases (BusinessId, Id);
ALTER TABLE dbo.RecoveryOffers ADD CONSTRAINT FK_RecoveryOffers_Waitlist              FOREIGN KEY (BusinessId, WaitlistEntryId)          REFERENCES dbo.WaitlistEntries (BusinessId, Id);

-- Users
CREATE UNIQUE INDEX UX_Users_NormalizedEmail ON dbo.Users (NormalizedEmail);

-- Catalog listing
CREATE INDEX IX_StaffMembers_Business  ON dbo.StaffMembers (BusinessId, Name, Id);
CREATE INDEX IX_Services_Business      ON dbo.Services (BusinessId, Name, Id);
CREATE INDEX IX_Customers_Business     ON dbo.Customers (BusinessId, Name, Id);

-- Scheduling: overlap probes by staff and by customer
CREATE INDEX IX_Appointments_Staff    ON dbo.Appointments (BusinessId, StaffId, StartAtUtc)    INCLUDE (EndAtUtc, Status);
CREATE INDEX IX_Appointments_Customer ON dbo.Appointments (BusinessId, CustomerId, StartAtUtc) INCLUDE (EndAtUtc, Status);
CREATE INDEX IX_Appointments_Start    ON dbo.Appointments (BusinessId, StartAtUtc, Id);
-- One replacement appointment per recovery case
CREATE UNIQUE INDEX UX_Appointments_RecoveryCaseId ON dbo.Appointments (RecoveryCaseId) WHERE RecoveryCaseId IS NOT NULL;

-- Waitlist matching
CREATE INDEX IX_WaitlistEntries_Service ON dbo.WaitlistEntries (BusinessId, ServiceId, Status);

-- One case per cancelled original; a replacement belongs to at most one case
CREATE UNIQUE INDEX UX_RecoveryCases_OriginalAppointmentId    ON dbo.RecoveryCases (OriginalAppointmentId);
CREATE UNIQUE INDEX UX_RecoveryCases_ReplacementAppointmentId ON dbo.RecoveryCases (ReplacementAppointmentId) WHERE ReplacementAppointmentId IS NOT NULL;
CREATE INDEX IX_RecoveryCases_Status ON dbo.RecoveryCases (BusinessId, Status);

-- Offers: opaque token hash, one pending and one accepted per case, one offer per candidate per case
CREATE UNIQUE INDEX UX_RecoveryOffers_TokenHash       ON dbo.RecoveryOffers (TokenHash);
CREATE UNIQUE INDEX UX_RecoveryOffers_PendingPerCase  ON dbo.RecoveryOffers (RecoveryCaseId) WHERE Status = N'pending';
CREATE UNIQUE INDEX UX_RecoveryOffers_AcceptedPerCase ON dbo.RecoveryOffers (RecoveryCaseId) WHERE Status = N'accepted';
CREATE UNIQUE INDEX UX_RecoveryOffers_CaseCandidate   ON dbo.RecoveryOffers (RecoveryCaseId, WaitlistEntryId);
CREATE INDEX IX_RecoveryOffers_Case ON dbo.RecoveryOffers (BusinessId, RecoveryCaseId, Status, ExpiresAtUtc);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'002_constraints_indexes.sql');
COMMIT TRANSACTION;
