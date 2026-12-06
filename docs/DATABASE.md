# NafaFlow database

SQL Server (developed against 2025 Express, compatible with 2019+). The scripts in `database/schema/` are the **schema
authority**. EF Core is generated from the live database (database-first). EF migrations are used for one thing only: delivery. `backend/src/NafaFlow.Migrations` wraps
each script (embedded verbatim, one migration per script) so `dotnet ef migrations bundle` can build `efbundle.exe`, which creates the database and applies the scripts on
a VM without SDK or `sqlcmd` (see docs/DEPLOYMENT.md section 6). Migrations are never generated from a model, and a new script needs its class in `SchemaMigrations.cs`.

## Files

| Path | Purpose |
|---|---|
| `database/schema/000_create_database.sql` | creates the database only if it does not exist (`$(DbName)`), never drops anything |
| `database/schema/001_create.sql` | tables, defaults, primary keys, check constraints, `rowversion` columns |
| `database/schema/002_constraints_indexes.sql` | tenant unique keys, composite foreign keys, the circular Appointments/RecoveryCases FK, indexes |
| `database/schema/003_business_logo.sql` | `dbo.BusinessLogos` (one logo per business: type, bytes <= 512 KB, SHA-256), forward-only |
| `database/schema/004_customer_portal.sql` | forward-only upgrade: `CustomerAccounts`, `CustomerAccountLinks`, `PortalInvites` (applied after `schema/*.sql` by `Apply-Database.ps1`) |
| `database/schema/005_appointment_payment.sql` | `Appointments.PaymentStatus` (`unpaid`/`paid`, default `unpaid`) and `PaidAtUtc`; CHECKs tie them together (paid <=> timestamp) and keep the timestamp at UTC offset 0 |
| `database/schema/006_business_working_hours.sql` | `Businesses.WorkStartMinute` / `WorkEndMinute` (smallint, minutes since PKT midnight, default 540 / 1260 = 09:00-21:00); CHECKs: quarter-hour steps, at least 60 minutes, 0-1440 |
| `database/schema/007_customer_active.sql` | `Customers.IsActive` (bit NOT NULL, default 1 so every existing customer stays active); the rules that use it live in the application |
| `database/schema/008_user_roles.sql` | `CK_Users_Role` widened from owner / staff to owner / manager / staff; existing rows unchanged. What each role may do is enforced by the API |
| `database/Apply-Database.ps1` | ordered, idempotent runner; records each script in `dbo.SchemaVersions` and skips applied ones |
| `database/verification/*.sql`, `Run-Verification.ps1` | schema assertions and negative probes on a throwaway `NafaFlow_Test_<runId>` database |
| `database/seeds/README.md` | demo data is created by the API seeder, not SQL |

## Apply

```powershell
./database/Apply-Database.ps1 -Server '.\SQLEXPRESS'                                  # Windows authentication
./database/Apply-Database.ps1 -Server 'host,1433' -User app_deployer -Password $env:DB_ADMIN_PASSWORD   # SQL login
```

The runner accepts only the database names `NafaFlow` and `NafaFlow_Test_*` (override with `-AllowOtherName` for a
deliberately different production name). Re-running is a no-op: already applied scripts are skipped. A new change is a new numbered
script (`003_*.sql`); applied scripts are never edited in place.

## Model

```mermaid
erDiagram
    Businesses ||--o{ Users : has
    Businesses ||--o{ StaffMembers : has
    Businesses ||--o{ Services : has
    Businesses ||--o{ Customers : has
    Customers ||--o{ Appointments : books
    StaffMembers ||--o{ Appointments : serves
    Services ||--o{ Appointments : "is booked as"
    Customers ||--o{ WaitlistEntries : joins
    Services ||--o{ WaitlistEntries : wants
    Appointments ||--o| RecoveryCases : "original of"
    RecoveryCases ||--o| Appointments : "replaced by"
    RecoveryCases ||--o{ RecoveryOffers : issues
    WaitlistEntries ||--o{ RecoveryOffers : receives
```

| Table | Notes |
|---|---|
| `Businesses` | tenant root; `TimeZone`, `Currency` (`char(3)`, constrained to `PKR`) |
| `Users` | `NormalizedEmail` unique across the system, `PasswordHash` (ASP.NET Core Identity hasher), `Role` owner/staff, `IsActive` |
| `StaffMembers`, `Services`, `Customers` | per-tenant catalogue; services have `DurationMinutes` (15-240 range check) and `Price decimal(18,2)`; customers need an email or a phone (`+` and digits, 8-16 characters) |
| `Appointments` | `StartAtUtc`/`EndAtUtc`, `Price` snapshot, `Status` confirmed/completed/cancelled/noShow, cancel reason and time, `RecoveryCaseId` for replacements, `RowVersion` |
| `WaitlistEntries` | availability window, `PreferredStaffId`, `ConsentToContact`, `Priority` normal/high, `Status` waiting/booked/withdrawn, `RowVersion` |
| `RecoveryCases` | one per cancelled appointment: `Status` open/offered/recovered/expired/closed, `ReplacementAppointmentId`, `CloseReasonCode`, `RowVersion` |
| `RecoveryOffers` | `TokenHash binary(32)` (SHA-256 of the link token, the token itself is never stored), `Score`, `Status`, `ExpiresAtUtc`, `RowVersion` |
| `CustomerAccounts` | global customer login: `NormalizedEmail` unique, `PasswordHash` (Identity hasher), `IsActive` |
| `CustomerAccountLinks` | `AccountId` -> one `Customers` row through the composite FK `(BusinessId, CustomerId)`; unique per customer, so a row belongs to at most one account while an account can span businesses |
| `PortalInvites` | `TokenHash binary(32)` unique (SHA-256, token never stored), `ExpiresAtUtc`, `UsedAtUtc`/`UsedByAccountId` (both or neither), tenant-consistent `CustomerId` and `CreatedByUserId` |
| `BusinessLogos` | `BusinessId` is the primary key and a non-cascading FK to `Businesses`; `ContentType` limited to `image/png`, `image/jpeg`, `image/webp`; `Data varbinary(max)` with `DATALENGTH` 1..524288; `Sha256 binary(32)` must equal `HASHBYTES('SHA2_256', Data)`; `UpdatedAtUtc` UTC. See the logo section of `BACKEND.md` |
| `SchemaVersions` | applied scripts |

All primary keys are `uniqueidentifier` (default `NEWSEQUENTIALID()`; the API supplies version 7 GUIDs). All times are
`datetimeoffset(0)` stored at offset `+00:00` (enforced by `CK_*_Utc*` constraints). Money is `decimal(18,2)`.

## Integrity rules enforced by the database

- **Tenant consistency**: each tenant table has `UNIQUE (BusinessId, Id)` and every cross-table reference is a composite FK
  `(BusinessId, XId)`, so a row can never point at another tenant's customer, staff, service, appointment, case or entry. The 11
  composite keys are named and asserted by `001_verify_schema.sql`.
- **No cascades**: no foreign key deletes or updates anything. Rows are archived (`IsActive`, statuses), not deleted.
- **One recovery per original appointment** (`UX_RecoveryCases_OriginalAppointmentId`), **one replacement per case**
  (`UX_RecoveryCases_ReplacementAppointmentId`, `UX_Appointments_RecoveryCaseId`, filtered).
- **One pending offer and one accepted offer per case** (`UX_RecoveryOffers_PendingPerCase`, `UX_RecoveryOffers_AcceptedPerCase`,
  filtered on status), **one offer per case and candidate** (`UX_RecoveryOffers_CaseCandidate`), unique token hash
  (`UX_RecoveryOffers_TokenHash`).
- **Check constraints** for statuses, role, priority, currency, name lengths, phone format, price >= 0, `EndAtUtc > StartAtUtc`,
  availability range, score >= 0, "cancelled appointments carry a cancel time", "a recovered case has a replacement", "a closed
  case has a reason code".
- `rowversion` on appointments, waitlist entries, cases and offers for optimistic concurrency (the API additionally serialises
  per tenant with `sp_getapplock`, see `BACKEND.md`).

Indexes that matter for the common queries: `IX_Appointments_Staff` and `IX_Appointments_Customer` (overlap checks),
`IX_WaitlistEntries_Service` (candidate search), `IX_RecoveryCases_Status`, `IX_RecoveryOffers_Case`, `UX_Users_NormalizedEmail`.
Queries filter `BusinessId` first, so every index leads with the tenant or a selective key.

## EF Core scaffold (database-first)

`backend/src/NafaFlow.Infrastructure/Persistence/` is generated and committed; do not edit `Generated/` by hand. After a
schema change, apply the new script and re-scaffold from the repository root:

```powershell
dotnet tool restore --tool-manifest backend/dotnet-tools.json
dotnet ef dbcontext scaffold "Server=.\SQLEXPRESS;Database=NafaFlow;Trusted_Connection=True;TrustServerCertificate=True" Microsoft.EntityFrameworkCore.SqlServer `
  --project backend/src/NafaFlow.Infrastructure --startup-project backend/src/NafaFlow.API `
  --context NafaFlowDbContext --context-dir Persistence --output-dir Persistence/Generated `
  --namespace NafaFlow.Infrastructure.Persistence.Generated --context-namespace NafaFlow.Infrastructure.Persistence `
  --no-onconfiguring --force
```

Running this command against the current schema reproduces the committed files byte for byte (checked before hand-off). Because
several tables have two foreign keys to the same table, the generated navigation property names are ambiguous, so services
query by joining on the id columns instead of navigating.

## Safety

- The SQL Express instance used for development also hosts unrelated databases. Scripts and tooling only touch `NafaFlow`
  and `NafaFlow_Test_*`; the verification runner drops only the throwaway database it created, by exact name.
- No script drops or truncates `NafaFlow`. A destructive reset is a deliberate manual step.
- Back up before any production schema change: `BACKUP DATABASE NafaFlow TO DISK = '...'` (see `DEPLOYMENT.md`).
- Production connection strings and SQL logins are configured on the host (environment variables), never committed.
