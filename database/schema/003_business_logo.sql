-- NafaFlow schema v3 - business logo (one raster image per business, stored in the database so backups include it).
-- Forward-only: applied scripts are never edited. The API validates magic bytes and size; the constraints below are the
-- second line of defence so a bug or a manual insert can never store an SVG, an oversized blob or a mismatched hash.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET XACT_ABORT ON;
BEGIN TRANSACTION;

CREATE TABLE dbo.BusinessLogos (
    BusinessId   uniqueidentifier NOT NULL,
    ContentType  nvarchar(32)     NOT NULL,
    Data         varbinary(max)   NOT NULL,
    Sha256       binary(32)       NOT NULL,
    UpdatedAtUtc datetimeoffset(0) NOT NULL CONSTRAINT DF_BusinessLogos_UpdatedAtUtc DEFAULT (TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')),
    CONSTRAINT PK_BusinessLogos PRIMARY KEY (BusinessId),
    -- the primary key is also the foreign key: at most one logo per business, never a cascade
    CONSTRAINT FK_BusinessLogos_Businesses FOREIGN KEY (BusinessId) REFERENCES dbo.Businesses (Id),
    CONSTRAINT CK_BusinessLogos_ContentType CHECK (ContentType IN (N'image/png', N'image/jpeg', N'image/webp')),
    CONSTRAINT CK_BusinessLogos_Data CHECK (DATALENGTH(Data) BETWEEN 1 AND 524288),
    CONSTRAINT CK_BusinessLogos_Sha256 CHECK (Sha256 = HASHBYTES('SHA2_256', Data)),
    CONSTRAINT CK_BusinessLogos_UtcUpdated CHECK (DATEPART(TZOFFSET, UpdatedAtUtc) = 0)
);

INSERT INTO dbo.SchemaVersions (ScriptName) VALUES (N'003_business_logo.sql');
COMMIT TRANSACTION;
