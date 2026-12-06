---
name: nafa-iis-deployment
description: Use when packaging, installing, verifying or rolling back NafaFlow on Windows IIS (same-origin SPA + API, app pool identity, Data Protection keys, SQL Server). Never claim a deployment without a health check against the real host.
---

# NafaFlow IIS deployment

## Shape
One IIS site, ASP.NET Core Module V2 in-process, app pool **No Managed Code** + `ApplicationPoolIdentity`. The API serves the built React app from `wwwroot` and `/api/v1/*` on the same origin (no CORS). Full procedure: `docs/DEPLOYMENT.md`.

## Procedure
```powershell
./deployment/scripts/Publish-NafaFlow.ps1                         # npm ci/build + dotnet publish + efbundle.exe -> deployment/artifacts/package and NafaFlow-<commit>-win-x64.zip
./deployment/scripts/Publish-NafaFlow.ps1 -FrontendDist <dist>    # when the frontend is built elsewhere
# on the host, elevated:
./scripts/Install-NafaFlow.ps1 -PackagePath <package> -PublicBaseUrl https://<host> -HostName <host> -HttpsPort 443 -CertThumbprint <thumb>
./scripts/Install-NafaFlow.ps1 ... -WhatIf                        # preview
```
The publish script fails (no package) when `index.html` or `.js/.css` assets are missing: a package without a frontend is a broken release. It also fails when a `database/schema` script has no migration class in `backend/src/NafaFlow.Migrations/SchemaMigrations.cs`. The package is API + web app (one site, one domain) + `database\efbundle.exe`; the SQL server defaults to `.` (shipped `appsettings.Production.json`), no sqlcmd/SDK needed on the VM.

## Rules
- Environment, not files: `ASPNETCORE_ENVIRONMENT=Production`, `ConnectionStrings__DefaultConnection` (Windows auth -> no password), `NafaFlow__PublicBaseUrl` (public origin, used in offer links), `NafaFlow__RequireSecureCookies=true`, `NafaFlow__DataProtectionKeyPath=C:\ProgramData\NafaFlow\keys`. No secret in the repo, in `web.config` under source control, or in logged arguments.
- App identity: read on the site, modify only on `logs\` and the key folder; SQL `db_datareader` + `db_datawriter` only (no DDL). Schema changes are a separate admin step (`database\efbundle.exe`, or `Apply-Database.ps1`), after a backup.
- Data Protection keys must outlive recycles/deploys, or everyone is logged out and CSRF tokens break.
- Demo seed (`NafaFlow__DemoSeedEnabled`) stays off unless the host is explicitly a labelled demo with synthetic data.
- Keep the previous release under `C:\ProgramData\NafaFlow\releases\<timestamp>`; rollback = stop pool, robocopy it back, start pool.

## Verify (all required before saying "deployed")
```powershell
Invoke-RestMethod https://<host>/api/v1/health                    # {"status":"healthy"}
(Invoke-WebRequest https://<host>/).Headers['Content-Security-Policy']
Invoke-WebRequest https://<host>/openapi/v1.json                  # must be 404 in Production
./deployment/scripts/Smoke-Test.ps1 -BaseUrl https://<host>       # synthetic tenant, 40 checks
Get-Content <package>/manifest.json                               # commit + hashes match what was intended
```
Record the URL, commit and time. If no public host was provided or reachable, say "not deployed" and give the commands.
