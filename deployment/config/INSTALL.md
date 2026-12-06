# NafaFlow package: install on the Windows VM (IIS, one domain)

This package holds the API **and** the built web app. IIS serves both from one site, so the site, the API (`/api/v1/*`) and the
live-update hub (`/hubs/live`) share one domain and one origin: no CORS, no second site.

```
app\            IIS site content: NafaFlow.API.dll, web.config, appsettings.Production.json, wwwroot\ (the React app)
database\       efbundle.exe (creates and upgrades the database), schema\ (the SQL it runs, for review), Apply-Database.ps1 (fallback)
scripts\        Install-NafaFlow.ps1
manifest.json   commit, build time and hashes
```

## One-time prerequisites on the VM
1. IIS with *Web Server > Application Development > WebSocket Protocol* (live updates; the app still works without it).
2. The **.NET 10 ASP.NET Core Hosting Bundle**, then `iisreset`.
3. SQL Server on the same VM as the default instance (`.`), with the installing Windows account allowed to create databases.
4. A certificate for the domain in `LocalMachine\My` (note its thumbprint).
No SDK, no sqlcmd and no Node are needed on the VM.

## Install (elevated PowerShell, from the extracted package folder)
```powershell
./scripts/Install-NafaFlow.ps1 -PackagePath . -PublicBaseUrl https://nafaflow.example.com `
    -HostName nafaflow.example.com -HttpsPort 443 -CertThumbprint <thumbprint>
```
It creates the app pool and site, copies `app\`, writes the domain-specific settings, runs `database\efbundle.exe` against `.` (creates the
`NafaFlow` database on first run, applies only the missing scripts afterwards), gives the app pool identity read/write on the data only,
starts the site and requires `GET /api/v1/health` to answer 200. Add `-WhatIf` first to preview.

Only the database, without IIS (for example a DBA run), from `database\`:
```powershell
./efbundle.exe --connection "Server=.;Database=NafaFlow;Trusted_Connection=True;TrustServerCertificate=True;Encrypt=True"
```

## Check
```powershell
Invoke-RestMethod https://nafaflow.example.com/api/v1/health      # {"status":"healthy"}
```
Open `https://nafaflow.example.com/` in a browser: the web app loads from the same domain. Then register the first business (the
first user becomes its owner). Details, rollback and settings: docs/DEPLOYMENT.md in the repository.
