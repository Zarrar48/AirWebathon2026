-- NafaFlow schema v1 - tables, columns, defaults and CHECK constraints.
-- Source of truth for persistence. EF migrations are NOT used; the EF model is scaffolded from this schema.
-- Foreign keys / indexes / filtered unique indexes live in 002_constraints_indexes.sql.
SET NOCOUNT ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

CREATE TABLE dbo.SchemaVersions (
    ScriptName   nvarchar(200)    NOT NULL,
    AppliedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_SchemaVersions_AppliedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_SchemaVersions PRIMARY KEY (ScriptName)
);

CREATE TABLE dbo.Businesses (
    Id           uniqueidentifier NOT NULL CONSTRAINT DF_Businesses_Id DEFAULT NEWSEQUENTIALID(),
    Name         nvarchar(100)    NOT NULL,
    TimeZone     nvarchar(64)     NOT NULL CONSTRAINT DF_Businesses_TimeZone DEFAULT N'Asia/Karachi',
    Currency     char(3)          NOT NULL CONSTRAINT DF_Businesses_Currency DEFAULT 'PKR',
    CreatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_Businesses_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_Businesses_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_Businesses PRIMARY KEY (Id),
    CONSTRAINT CK_Businesses_Name CHECK (LEN(LTRIM(RTRIM(Name))) BETWEEN 2 AND 100),
    CONSTRAINT CK_Businesses_Currency CHECK (Currency = 'PKR')
);

CREATE TABLE dbo.Users (
    Id              uniqueidentifier NOT NULL CONSTRAINT DF_Users_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId      uniqueidentifier NOT NULL,
    Name            nvarchar(100)    NOT NULL,
    Email           nvarchar(254)    NOT NULL,
    NormalizedEmail nvarchar(254)    NOT NULL,
    PasswordHash    nvarchar(512)    NOT NULL,
    Role            nvarchar(16)     NOT NULL,
    IsActive        bit              NOT NULL CONSTRAINT DF_Users_IsActive DEFAULT (1),
    CreatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_Users_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_Users_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_Users PRIMARY KEY (Id),
    CONSTRAINT CK_Users_Role CHECK (Role IN (N'owner', N'staff')),
    CONSTRAINT CK_Users_Name CHECK (LEN(LTRIM(RTRIM(Name))) BETWEEN 2 AND 100)
);

CREATE TABLE dbo.StaffMembers (
    Id           uniqueidentifier NOT NULL CONSTRAINT DF_StaffMembers_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId   uniqueidentifier NOT NULL,
    Name         nvarchar(100)    NOT NULL,
    IsActive     bit              NOT NULL CONSTRAINT DF_StaffMembers_IsActive DEFAULT (1),
    CreatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_StaffMembers_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_StaffMembers_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_StaffMembers PRIMARY KEY (Id),
    CONSTRAINT CK_StaffMembers_Name CHECK (LEN(LTRIM(RTRIM(Name))) BETWEEN 2 AND 100)
);

CREATE TABLE dbo.Services (
    Id              uniqueidentifier NOT NULL CONSTRAINT DF_Services_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId      uniqueidentifier NOT NULL,
    Name            nvarchar(100)    NOT NULL,
    DurationMinutes int              NOT NULL,
    Price           decimal(18,2)    NOT NULL,
    IsActive        bit              NOT NULL CONSTRAINT DF_Services_IsActive DEFAULT (1),
    CreatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_Services_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_Services_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_Services PRIMARY KEY (Id),
    CONSTRAINT CK_Services_Name CHECK (LEN(LTRIM(RTRIM(Name))) BETWEEN 2 AND 100),
    CONSTRAINT CK_Services_Duration CHECK (DurationMinutes BETWEEN 15 AND 240),
    CONSTRAINT CK_Services_Price CHECK (Price BETWEEN 0.01 AND 1000000)
);

CREATE TABLE dbo.Customers (
    Id           uniqueidentifier NOT NULL CONSTRAINT DF_Customers_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId   uniqueidentifier NOT NULL,
    Name         nvarchar(100)    NOT NULL,
    Email        nvarchar(254)    NULL,
    Phone        nvarchar(16)     NULL,
    CreatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_Customers_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_Customers_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_Customers PRIMARY KEY (Id),
    CONSTRAINT CK_Customers_Name CHECK (LEN(LTRIM(RTRIM(Name))) BETWEEN 2 AND 100),
    CONSTRAINT CK_Customers_Contact CHECK (Email IS NOT NULL OR Phone IS NOT NULL),
    CONSTRAINT CK_Customers_Phone CHECK (Phone IS NULL OR (Phone LIKE N'+%' AND SUBSTRING(Phone, 2, 20) NOT LIKE N'%[^0-9]%' AND LEN(Phone) BETWEEN 8 AND 16))
);

CREATE TABLE dbo.Appointments (
    Id              uniqueidentifier NOT NULL CONSTRAINT DF_Appointments_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId      uniqueidentifier NOT NULL,
    CustomerId      uniqueidentifier NOT NULL,
    StaffId         uniqueidentifier NOT NULL,
    ServiceId       uniqueidentifier NOT NULL,
    StartAtUtc      datetimeoffset(0) NOT NULL,
    EndAtUtc        datetimeoffset(0) NOT NULL,
    Price           decimal(18,2)    NOT NULL,
    Status          nvarchar(20)     NOT NULL CONSTRAINT DF_Appointments_Status DEFAULT N'confirmed',
    Notes           nvarchar(500)    NULL,
    CancelReason    nvarchar(500)    NULL,
    CancelledAtUtc  datetimeoffset(0) NULL,
    RecoveryCaseId  uniqueidentifier NULL,
    CreatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_Appointments_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc    datetimeoffset(0) NOT NULL CONSTRAINT DF_Appointments_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    RowVersion      rowversion       NOT NULL,
    CONSTRAINT PK_Appointments PRIMARY KEY (Id),
    CONSTRAINT CK_Appointments_Status CHECK (Status IN (N'confirmed', N'cancelled', N'completed', N'noShow')),
    CONSTRAINT CK_Appointments_Range CHECK (EndAtUtc > StartAtUtc),
    CONSTRAINT CK_Appointments_Price CHECK (Price > 0),
    CONSTRAINT CK_Appointments_UtcStart CHECK (DATEPART(TZOFFSET, StartAtUtc) = 0),
    CONSTRAINT CK_Appointments_UtcEnd CHECK (DATEPART(TZOFFSET, EndAtUtc) = 0),
    CONSTRAINT CK_Appointments_CancelState CHECK (Status <> N'cancelled' OR CancelledAtUtc IS NOT NULL)
);

CREATE TABLE dbo.WaitlistEntries (
    Id                uniqueidentifier NOT NULL CONSTRAINT DF_WaitlistEntries_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId        uniqueidentifier NOT NULL,
    CustomerId        uniqueidentifier NOT NULL,
    ServiceId         uniqueidentifier NOT NULL,
    PreferredStaffId  uniqueidentifier NULL,
    AvailableFromUtc  datetimeoffset(0) NOT NULL,
    AvailableToUtc    datetimeoffset(0) NOT NULL,
    ConsentToContact  bit              NOT NULL,
    Priority          nvarchar(16)     NOT NULL CONSTRAINT DF_WaitlistEntries_Priority DEFAULT N'normal',
    Status            nvarchar(16)     NOT NULL CONSTRAINT DF_WaitlistEntries_Status DEFAULT N'waiting',
    CreatedAtUtc      datetimeoffset(0) NOT NULL CONSTRAINT DF_WaitlistEntries_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc      datetimeoffset(0) NOT NULL CONSTRAINT DF_WaitlistEntries_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    RowVersion        rowversion       NOT NULL,
    CONSTRAINT PK_WaitlistEntries PRIMARY KEY (Id),
    CONSTRAINT CK_WaitlistEntries_Priority CHECK (Priority IN (N'normal', N'high')),
    CONSTRAINT CK_WaitlistEntries_Status CHECK (Status IN (N'waiting', N'booked', N'withdrawn')),
    CONSTRAINT CK_WaitlistEntries_Range CHECK (AvailableToUtc > AvailableFromUtc),
    CONSTRAINT CK_WaitlistEntries_UtcFrom CHECK (DATEPART(TZOFFSET, AvailableFromUtc) = 0),
    CONSTRAINT CK_WaitlistEntries_UtcTo CHECK (DATEPART(TZOFFSET, AvailableToUtc) = 0)
);

CREATE TABLE dbo.RecoveryCases (
    Id                         uniqueidentifier NOT NULL CONSTRAINT DF_RecoveryCases_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId                 uniqueidentifier NOT NULL,
    OriginalAppointmentId      uniqueidentifier NOT NULL,
    ReplacementAppointmentId   uniqueidentifier NULL,
    Status                     nvarchar(16)     NOT NULL CONSTRAINT DF_RecoveryCases_Status DEFAULT N'open',
    ClosedAtUtc                datetimeoffset(0) NULL,
    CloseReason                nvarchar(500)    NULL,
    CloseReasonCode            nvarchar(24)     NULL, -- internal only, never exposed in public DTOs
    CreatedAtUtc               datetimeoffset(0) NOT NULL CONSTRAINT DF_RecoveryCases_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc               datetimeoffset(0) NOT NULL CONSTRAINT DF_RecoveryCases_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    RowVersion                 rowversion       NOT NULL,
    CONSTRAINT PK_RecoveryCases PRIMARY KEY (Id),
    CONSTRAINT CK_RecoveryCases_Status CHECK (Status IN (N'open', N'offered', N'recovered', N'expired', N'closed')),
    CONSTRAINT CK_RecoveryCases_CloseReasonCode CHECK (CloseReasonCode IS NULL OR CloseReasonCode IN (N'manualFill', N'replacementCancelled', N'replacementNoShow', N'manualClose')),
    CONSTRAINT CK_RecoveryCases_ClosedHasCode CHECK (Status <> N'closed' OR CloseReasonCode IS NOT NULL),
    CONSTRAINT CK_RecoveryCases_RecoveredHasReplacement CHECK (Status <> N'recovered' OR ReplacementAppointmentId IS NOT NULL)
);

CREATE TABLE dbo.RecoveryOffers (
    Id               uniqueidentifier NOT NULL CONSTRAINT DF_RecoveryOffers_Id DEFAULT NEWSEQUENTIALID(),
    BusinessId       uniqueidentifier NOT NULL,
    RecoveryCaseId   uniqueidentifier NOT NULL,
    WaitlistEntryId  uniqueidentifier NOT NULL,
    TokenHash        binary(32)       NOT NULL, -- SHA-256 of the opaque token; plaintext is never stored
    Score            int              NOT NULL,
    Status           nvarchar(16)     NOT NULL CONSTRAINT DF_RecoveryOffers_Status DEFAULT N'pending',
    ExpiresAtUtc     datetimeoffset(0) NOT NULL,
    RespondedAtUtc   datetimeoffset(0) NULL,
    CreatedAtUtc     datetimeoffset(0) NOT NULL CONSTRAINT DF_RecoveryOffers_CreatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    UpdatedAtUtc     datetimeoffset(0) NOT NULL CONSTRAINT DF_RecoveryOffers_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    RowVersion       rowversion       NOT NULL,
    CONSTRAINT PK_RecoveryOffers PRIMARY KEY (Id),
    CONSTRAINT CK_RecoveryOffers_Status CHECK (Status IN (N'pending', N'accepted', N'declined', N'expired', N'revoked')),
    CONSTRAINT CK_RecoveryOffers_Score CHECK (Score >= 0),
    CONSTRAINT CK_RecoveryOffers_UtcExpiry CHECK (DATEPART(TZOFFSET, ExpiresAtUtc) = 0)
);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'001_create.sql');
COMMIT TRANSACTION;
