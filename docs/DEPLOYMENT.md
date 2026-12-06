# NafaFlow deployment (Windows / IIS, same origin)

One IIS site serves everything on one origin: the built React app (`wwwroot`) and the API (`/api/v1/*`). Same origin means no
CORS, a SameSite=Lax cookie that just works, and the offer links (`/offer/<token>`) are plain SPA routes.

```
browser --HTTPS--> IIS (ASP.NET Core Module V2, in-process) --> NafaFlow.API.dll --Windows auth--> SQL Server (NafaFlow)
                     |  /api/v1/*   -> API       |  everything else GET -> wwwroot/index.html (SPA fallback)
```

## Status of this document (read first)

| Verified on the development machine | Not verified (needs a real host) |
|---|---|
| `Publish-NafaFlow.ps1` produces the package; it refuses to build without `index.html` and assets | `Install-NafaFlow.ps1` against a real IIS (it parses, supports `-WhatIf`, but was not run elevated here) |
| The published package runs in `Production` mode: SPA at `/`, deep links, immutable asset caching, API 404 JSON, no `/openapi`, config/DLL not served, 40/40 smoke checks | HTTPS binding, `Secure` cookie and HSTS behaviour on a public domain |
| The app works with only `db_datareader` + `db_datawriter` (tenant lock, DML), DDL and `DROP` are denied | Hosting Bundle / `AspNetCoreModuleV2` presence, app pool identity ACLs, Event Log output |

No public host has been provided, so **nothing is deployed yet**. The commands below are the intended procedure.

## Frontend integration (verified locally against `origin/feature/frontend` @ 6c8a86e)

- **Dev**: API `http://localhost:5080` + `npm run dev` in `frontend/` (Vite on 5173 proxies `/api` to 5080; `VITE_USE_MOCKS` must stay `false`). Needs Node 22+.
- **Production shape**: `Publish-NafaFlow.ps1 -FrontendPath <repo>/frontend` builds the real app (37 assets, service worker, manifest) into `wwwroot`. That package was run in `Production` mode: login, deep links, bad offer link, 404 page, no CSP violations, HttpOnly cookie.
- **Flow driven through the real UI** (not mocks): login -> cancel appointment -> ranked candidates -> create offer -> open the public offer link -> accept -> recovered case, confirmed replacement and dashboard (confirmed 3,000, recovered 3,000, rate 100%); a double booking returns the backend 409 message to the user.
- **Not verifiable here**: service-worker registration (the embedded browser used for testing rejects even a trivial worker; the server delivers `sw.js` with correct headers), offline behaviour and PWA install.
- **Build tip**: stop the Vite dev server before running the publish script, otherwise `npm ci` fails with EPERM on locked files.
- **Known frontend issue (not changed, owner: frontend)**: the booking reference on the accepted-offer page is the first 8 hex characters of the appointment id (`OfferPage.tsx`). Ids are time-ordered, so those characters repeat for everything created within about a minute. Use the last 8 characters (the random part) instead.

## 1. Prerequisites on the host

- Windows Server 2019+ (or Windows 10/11) with the IIS role and **IIS Management Scripts and Tools**.
- **.NET 10 ASP.NET Core Hosting Bundle** (installs the runtime and `AspNetCoreModuleV2`). Restart IIS after installing (`iisreset`).
- IIS **WebSocket Protocol** feature (Server Manager: *Web Server > Application Development > WebSocket Protocol*; PowerShell:
  `Install-WindowsFeature Web-WebSockets`, or `Enable-WindowsOptionalFeature -Online -FeatureName IIS-WebSockets` on Windows 10/11),
  needed for live updates at `/hubs/live`. Without it the app still works: the browser silently falls back to long polling (one
  held request per open workspace). `web.config` needs no WebSocket setting (the module is on by default once installed);
  do not add `<webSocket enabled="false" />`.
- SQL Server 2019+ reachable from the host (Express is fine for the demo). `sqlcmd` on the path.
- A TLS certificate in `LocalMachine\My` for the public host name.
- A build machine (can be the same) with .NET SDK 10, Node 20+ (for the frontend) and Git.

## 2. Build the package (build machine)

```powershell
git checkout feature/backend   # or main once merged
./deployment/scripts/Publish-NafaFlow.ps1                       # npm ci + npm run build for ./frontend, then dotnet publish
./deployment/scripts/Publish-NafaFlow.ps1 -FrontendDist C:\build\dist   # alternative: use an existing frontend build
```

Result in `deployment/artifacts/package/` (ignored by git): `app\` (site content), `database\` (schema + runner), `scripts\`
(installer), `manifest.json` (commit, build time, SHA-256 of the API DLL and `index.html`). The script **stops with an error** if
`index.html` or the `.js/.css` assets are missing, so a broken frontend build never becomes a package. Copy the folder to the
host.

## 3. Install (IIS host, elevated PowerShell)

```powershell
./scripts/Install-NafaFlow.ps1 -PackagePath C:\drop\package -PublicBaseUrl https://nafaflow.example.com `
    -HostName nafaflow.example.com -HttpsPort 443 -CertThumbprint <thumbprint> -SqlServer '.\SQLEXPRESS'
# preview without changing anything:
./scripts/Install-NafaFlow.ps1 -PackagePath C:\drop\package -PublicBaseUrl https://nafaflow.example.com -WhatIf
```

What it does, in order (all idempotent): checks the package and the Hosting Bundle; copies the existing site to
`C:\ProgramData\NafaFlow\releases\<timestamp>`; stops the pool; copies the new content; writes the environment variables into
`web.config`; creates the app pool (**No Managed Code**, `ApplicationPoolIdentity`) and the site with HTTP/HTTPS bindings; grants
`IIS APPPOOL\NafaFlow` read on the site, modify on `logs\` and on the Data Protection key folder; applies the schema; creates
the SQL login/user for the app pool identity with `db_datareader` + `db_datawriter` only; starts the pool and requires
`GET /api/v1/health` to answer 200. Use `-SkipDatabase` if a DBA manages the database, then run the SQL in section 6 yourself.

### Manual equivalent (if the script cannot be used)

1. Copy `app\` to `C:\inetpub\NafaFlow`; create `C:\ProgramData\NafaFlow\keys`.
2. IIS Manager: new application pool `NafaFlow`, .NET CLR version **No Managed Code**, identity `ApplicationPoolIdentity`.
3. New site `NafaFlow` -> physical path above, bound to the pool, bindings for the host name (HTTP 80 and HTTPS 443 with the certificate).
4. Permissions (`icacls`): `IIS APPPOOL\NafaFlow` Read & execute on the site, **Modify** on `logs\` and on `C:\ProgramData\NafaFlow\keys`.
5. Set the environment variables below (in `web.config` `<environmentVariables>` or on the pool).
6. Apply the database (section 6) and recycle the pool.

## 4. Configuration

All values are environment variables (double underscore for sections). Nothing secret has to live in the repository or in
`web.config`: with Windows authentication to SQL Server the connection string holds no password.

| Variable | Production value |
|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` (hides `/openapi`, enables HSTS, ignores `appsettings.Development.json`) |
| `ConnectionStrings__DefaultConnection` | `Server=<host>;Database=NafaFlow;Trusted_Connection=True;TrustServerCertificate=True` (use a trusted certificate and drop `TrustServerCertificate` when possible) |
| `NafaFlow__PublicBaseUrl` | the public origin, e.g. `https://nafaflow.example.com` (used to build offer links) |
| `NafaFlow__RequireSecureCookies` | `true` (cookies only over HTTPS) |
| `NafaFlow__DataProtectionKeyPath` | `C:\ProgramData\NafaFlow\keys` (must survive recycles and redeploys; back it up) |
| `NafaFlow__KnownProxies__0` | set only when a reverse proxy/load balancer terminates TLS in front of IIS |
| `NafaFlow__DemoSeedEnabled` | leave unset/`false` in production; `true` only for a demo host, with seed passwords from the environment |

If SQL authentication is unavoidable, put the connection string in a **machine-level** environment variable or the host's secret
store, never in the repository, a script argument that is logged, or `web.config` committed anywhere.

## 5. HTTPS and headers

- Bind HTTPS with a real certificate; redirect HTTP to HTTPS with the IIS URL Rewrite module (or leave HTTP closed).
- The app sends HSTS (outside Development), `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, a
  same-origin CSP and `Cache-Control: no-store` for `/api` and `index.html`. `web.config` also removes the `Server` and
  `X-Powered-By` headers and limits request bodies to 1 MB.
- The cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` when `RequireSecureCookies=true`. Behind a TLS-terminating proxy set `KnownProxies`
  so the original scheme and client address are trusted.

## 6. Database

Apply from the package (idempotent, records versions in `dbo.SchemaVersions`):

```powershell
./database/Apply-Database.ps1 -Server 'sqlhost' -Database NafaFlow -AllowOtherName   # drop -AllowOtherName if the name is NafaFlow
```

Grant the app pool identity (what the installer runs; run it yourself with `-SkipDatabase`):

```sql
CREATE LOGIN [IIS APPPOOL\NafaFlow] FROM WINDOWS;      -- local SQL Server; on a remote server use DOMAIN\HOST$ for the machine account
USE NafaFlow;
CREATE USER [IIS APPPOOL\NafaFlow] FOR LOGIN [IIS APPPOOL\NafaFlow];
ALTER ROLE db_datareader ADD MEMBER [IIS APPPOOL\NafaFlow];
ALTER ROLE db_datawriter ADD MEMBER [IIS APPPOOL\NafaFlow];
```

The runtime account has no DDL rights: schema changes are always a deliberate `Apply-Database.ps1` run by an administrator.
Take a backup first (`BACKUP DATABASE NafaFlow TO DISK = N'D:\Backups\NafaFlow_<date>.bak' WITH CHECKSUM`).

## 7. Verify after every deploy

```powershell
Invoke-RestMethod https://nafaflow.example.com/api/v1/health            # {"status":"healthy"}
(Invoke-WebRequest https://nafaflow.example.com/).Headers['Content-Security-Policy']   # present
./deployment/scripts/Smoke-Test.ps1 -BaseUrl https://nafaflow.example.com   # creates its own synthetic tenant
```

Live updates (`/hubs/live`): an unauthenticated `Invoke-WebRequest -Method Post https://nafaflow.example.com/hubs/live/negotiate?negotiateVersion=1`
must answer **401** (the hub exists and is protected; 404 means the package is older than the live-update change). To prove WebSockets
end to end, run `deployment/scripts/realtime/Verify-Realtime.mjs` from a machine with Node 20+ against a non-production copy
(it creates synthetic tenants); in the browser dev tools the `live` connection should show status 101 (WebSocket), not repeated
long-poll requests.

The smoke test registers a throwaway synthetic business; do not run it against a database holding real customer data. Check
`manifest.json` (commit and hashes) against what you intended to ship. Open `/offer/<bad-token>` in a browser: the SPA must
render its "link not found" state, not an IIS error page.

## 8. Rollback

Code only (no schema change in the release):

```powershell
Stop-WebAppPool NafaFlow
robocopy C:\ProgramData\NafaFlow\releases\<timestamp> C:\inetpub\NafaFlow /MIR /XD logs
Start-WebAppPool NafaFlow
```

With a schema change: restore the pre-deploy backup into the same database name (only after stopping the pool), then restore
the matching release folder. The schema scripts are additive and idempotent; there are no down-scripts. Sessions survive a
rollback because the Data Protection keys are unchanged.

## 9. Operations and troubleshooting

| Symptom | Check |
|---|---|
| HTTP 500.30 / 500.0 on start | Windows Event Log (source `IIS AspNetCore Module V2`); enable `stdoutLogEnabled="true"` in `web.config` temporarily, then read `logs\stdout*` and turn it off |
| 500.19 / handler `aspNetCore` missing | Hosting Bundle not installed or IIS not restarted |
| `Login failed for user 'IIS APPPOOL\NafaFlow'` | database grant missing (section 6) |
| Everyone is logged out after each recycle | `DataProtectionKeyPath` not writable or not set; fix ACL on the key folder |
| Login works on HTTP but not on HTTPS (or the reverse) | `RequireSecureCookies` and bindings disagree; with a proxy set `KnownProxies` |
| All requests 429 | rate limit by client address; behind a proxy without `KnownProxies` every user shares the proxy address |
| Live updates work but every open workspace holds a long-poll request / no `101` in dev tools | the IIS **WebSocket Protocol** feature is not installed (prerequisites), or a proxy in front of IIS does not forward `Upgrade` headers |
| `/hubs/live` answers 403 `Origin not allowed` | the page origin differs from the site host and `NafaFlow__PublicBaseUrl`; fix `PublicBaseUrl` or add `NafaFlow__Realtime__AllowedOrigins__0` |
| SPA route returns IIS 404 | `web.config` was replaced by one without the `aspNetCore` handler; redeploy the package |
| `409 ... schedule is busy` | tenant lock wait exceeded `NafaFlow__LockTimeoutMs` (10 s); retry, then look for a blocking session in SQL Server |

Logs: the app logs to stdout/Event Log, and with the shipped log levels request URLs are not logged. Do not raise
`Microsoft.AspNetCore.Hosting.Diagnostics` to `Information` in production: that logs request paths, which include offer
tokens. Error responses (Problem Details) already redact the token in `instance`.
Use one IIS instance per database for the demo; the Data Protection keys and rate-limit counters are per machine.

## 10. Security checklist before go-live

- [ ] `ASPNETCORE_ENVIRONMENT=Production`, `/openapi/v1.json` returns 404
- [ ] HTTPS only, `RequireSecureCookies=true`, HSTS header present
- [ ] `DemoSeedEnabled` unset (or a demo host that is clearly labelled and holds only synthetic data)
- [ ] The app pool identity is not a member of `db_owner` / `sysadmin`
- [ ] No connection string password, API key or seed password in `web.config`, scripts or the repository
- [ ] `dotnet list backend/NafaFlow.slnx package --vulnerable --include-transitive` shows no vulnerable packages
- [ ] Key folder and database backups exist and have been restored at least once
