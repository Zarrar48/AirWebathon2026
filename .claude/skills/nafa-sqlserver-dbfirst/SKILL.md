---
name: nafa-sqlserver-dbfirst
description: Use when changing the NafaFlow SQL Server schema, constraints or indexes, re-scaffolding EF Core, or verifying data integrity. SQL scripts are the schema authority; EF is generated from the live database.
---

# NafaFlow SQL Server, database-first

## Rules
- `database/schema/NNN_*.sql` is the **only** schema authority. No model-driven EF migrations: the only EF migrations are the delivery wrapper in `backend/src/NafaFlow.Migrations` (one class per script in `SchemaMigrations.cs`, script embedded verbatim) that builds `efbundle.exe`. Applied scripts are never edited: a change is a new numbered script **plus its class there** (`Publish-NafaFlow.ps1` fails otherwise), recorded in `dbo.SchemaVersions` by the script itself.
- Only touch databases named `NafaFlow` or `NafaFlow_Test_*`. The SQL Express instance holds other people's databases. Never drop/truncate `NafaFlow`.
- Every tenant table: `BusinessId`, `UNIQUE (BusinessId, Id)`, and **composite FKs** `(BusinessId, XId)` to other tenant tables so a row can never reference another tenant. No cascading FKs.
- Invariants live in the database too: filtered unique indexes for "one pending offer per case", "one replacement per case", etc.; CHECK constraints for statuses, ranges, phone format, UTC offset (`DATEPART(TZOFFSET, col) = 0`), `EndAtUtc > StartAtUtc`.
- Types: `uniqueidentifier` keys (app supplies v7 GUIDs), `datetimeoffset(0)` UTC, `decimal(18,2)` money, `rowversion` on rows that are updated concurrently, `nvarchar` with explicit lengths. Filtered indexes need `QUOTED_IDENTIFIER ON` (use `sqlcmd -I`).
- Token secrets are stored as `binary(32)` SHA-256 hashes only.

## Workflow
```powershell
# 1. write database/schema/003_<what>.sql (idempotent where practical)
./database/Apply-Database.ps1 -Server '.\SQLEXPRESS'                       # applies only new scripts
# 2. re-scaffold (generated files are committed; never hand-edit Persistence/Generated)
dotnet tool restore --tool-manifest backend/dotnet-tools.json
dotnet ef dbcontext scaffold "Server=.\SQLEXPRESS;Database=NafaFlow;Trusted_Connection=True;TrustServerCertificate=True" Microsoft.EntityFrameworkCore.SqlServer `
  --project backend/src/NafaFlow.Infrastructure --startup-project backend/src/NafaFlow.API `
  --context NafaFlowDbContext --context-dir Persistence --output-dir Persistence/Generated `
  --namespace NafaFlow.Infrastructure.Persistence.Generated --context-namespace NafaFlow.Infrastructure.Persistence --no-onconfiguring --force
# 3. extend database/verification/001_verify_schema.sql with an assertion and a negative probe for the new rule
./database/verification/Run-Verification.ps1 -Server '.\SQLEXPRESS'       # builds NafaFlow_Test_<runId>, verifies, drops it
```

## Verify a change is safe
- Negative probes must fail with the **expected** error number (547 check/FK, 2601/2627 unique), not any error.
- Run the smoke and edge scripts afterwards: constraint changes often surface as 500s in services that assumed the old rule.
- Production: back up first, apply with an admin login; the app login only has `db_datareader` + `db_datawriter`.
