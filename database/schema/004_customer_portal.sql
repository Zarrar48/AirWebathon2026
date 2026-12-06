-- NafaFlow schema 004 - customer portal: global customer accounts, per-business links, single-use invites.
-- Forward-only and additive: touches no existing table. Applied by database/Apply-Database.ps1 in name order after 003_business_logo.sql.
--
-- CustomerAccounts      one global login per normalized email (a person can be a customer of several businesses)
-- CustomerAccountLinks  links an account to ONE Customers row; (BusinessId, CustomerId) is a tenant-consistent composite FK
-- PortalInvites         single-use, time-limited invite per customer; only the SHA-256 of the token is stored
-- No foreign key cascades. Rows are never deleted by the API.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

CREATE TABLE dbo.CustomerAccounts (
    Id              uniqueidentifier NOT NULL CONSTRAINT DF_CustomerAccounts_Id DEFAULT NEWSEQUENTIALID(),
    Email           nvarchar(254)    NOT NULL,
    NormalizedEmail nvarchar(254)    NOT NULL,
    PasswordHash    nvarchar(512)    NOT NULL,
    IsActive        bit              NOT NULL CONSTRAINT DF_CustomerAccounts_IsActive DEFAULT (1),
    CreatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_CustomerAccounts_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_CustomerAccounts_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_CustomerAccounts PRIMARY KEY (Id),
    CONSTRAINT CK_CustomerAccounts_Email CHECK (LEN(LTRIM(RTRIM(Email))) BETWEEN 3 AND 254 AND LEN(LTRIM(RTRIM(NormalizedEmail))) BETWEEN 3 AND 254)
);
CREATE UNIQUE INDEX UX_CustomerAccounts_NormalizedEmail ON dbo.CustomerAccounts (NormalizedEmail);

CREATE TABLE dbo.CustomerAccountLinks (
    Id           uniqueidentifier NOT NULL CONSTRAINT DF_CustomerAccountLinks_Id DEFAULT NEWSEQUENTIALID(),
    AccountId    uniqueidentifier NOT NULL,
    BusinessId   uniqueidentifier NOT NULL,
    CustomerId   uniqueidentifier NOT NULL,
    CreatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_CustomerAccountLinks_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_CustomerAccountLinks PRIMARY KEY (Id),
    CONSTRAINT FK_CustomerAccountLinks_Accounts   FOREIGN KEY (AccountId)             REFERENCES dbo.CustomerAccounts (Id),
    CONSTRAINT FK_CustomerAccountLinks_Businesses FOREIGN KEY (BusinessId)            REFERENCES dbo.Businesses (Id),
    CONSTRAINT FK_CustomerAccountLinks_Customers  FOREIGN KEY (BusinessId, CustomerId) REFERENCES dbo.Customers (BusinessId, Id)
);
-- A Customer row belongs to at most one account; an account lists its links by AccountId
CREATE UNIQUE INDEX UX_CustomerAccountLinks_Customer ON dbo.CustomerAccountLinks (CustomerId);
CREATE INDEX IX_CustomerAccountLinks_Account ON dbo.CustomerAccountLinks (AccountId) INCLUDE (BusinessId, CustomerId);

CREATE TABLE dbo.PortalInvites (
    Id              uniqueidentifier NOT NULL CONSTRAINT DF_PortalInvites_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId      uniqueidentifier NOT NULL,
    CustomerId      uniqueidentifier NOT NULL,
    CreatedByUserId uniqueidentifier NOT NULL,
    TokenHash       binary(32)       NOT NULL, -- SHA-256 of the opaque invite token; plaintext is never stored
    ExpiresAtUtc    datetimeoffset(0) NOT NULL,
    UsedAtUtc       datetimeoffset(0) NULL,
    UsedByAccountId uniqueidentifier NULL,
    CreatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_PortalInvites_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_PortalInvites PRIMARY KEY (Id),
    CONSTRAINT FK_PortalInvites_Businesses FOREIGN KEY (BusinessId)                  REFERENCES dbo.Businesses (Id),
    CONSTRAINT FK_PortalInvites_Customers  FOREIGN KEY (BusinessId, CustomerId)      REFERENCES dbo.Customers (BusinessId, Id),
    CONSTRAINT FK_PortalInvites_Users      FOREIGN KEY (BusinessId, CreatedByUserId) REFERENCES dbo.Users (BusinessId, Id),
    CONSTRAINT FK_PortalInvites_Accounts   FOREIGN KEY (UsedByAccountId)             REFERENCES dbo.CustomerAccounts (Id),
    CONSTRAINT CK_PortalInvites_UtcExpiry  CHECK (DATEPART(TZOFFSET, ExpiresAtUtc) = 0),
    CONSTRAINT CK_PortalInvites_UsedState  CHECK ((UsedAtUtc IS NULL AND UsedByAccountId IS NULL) OR (UsedAtUtc IS NOT NULL AND UsedByAccountId IS NOT NULL))
);
CREATE UNIQUE INDEX UX_PortalInvites_TokenHash ON dbo.PortalInvites (TokenHash);
CREATE INDEX IX_PortalInvites_Customer ON dbo.PortalInvites (BusinessId, CustomerId, UsedAtUtc, ExpiresAtUtc);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'004_customer_portal.sql');
COMMIT TRANSACTION;
