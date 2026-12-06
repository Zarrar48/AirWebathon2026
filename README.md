# NafaFlow

**Intelligent appointment and revenue recovery for salons.** When a booking is cancelled, NafaFlow does not just free the slot: it
ranks the waitlisted customers who can fill it, explains the ranking, creates a one-time offer link, and tracks the revenue that was
recovered. Built for Air Webathon '26 (Pakistan: PKR, Pakistan Standard Time).

- **Staff workspace** (React PWA): dashboard, calendar, appointments, waitlist, recovery hub, customers, services, team, settings, users.
- **Customer links**: a public offer page (`/offer/:token`) and a customer portal (`/portal`) where a customer sees and cancels their own appointments.
- **One site, one domain**: the API and the built web app are served by the same ASP.NET Core site (IIS in production), so there is no CORS.

```
Browser (React PWA)  ──HTTPS──▶  IIS / ASP.NET Core 10  ──Windows auth──▶  SQL Server
  /            web app (wwwroot)   /api/v1/*   REST + cookie auth + CSRF
  /offer/:token, /portal           /hubs/live  SignalR live updates
```

## What it does

| Area | Highlights |
|---|---|
| Scheduling | Double-booking is impossible (per-tenant database lock plus constraints); per-business working hours; paid / not paid marking; completed and no-show states |
| Revenue recovery | Cancellation opens a recovery case; ranked, explainable waitlist candidates (service match, preferred staff, priority, wait age, consent); one-time offer link (15 min); accept books the same slot at the same price |
| Insight | Dashboard of confirmed, at-risk and recovered revenue; rule-based, explainable cancellation risk per appointment; cancellation patterns |
| Customers | Customer list with active / inactive status (inactive customers cannot be booked, waitlisted or offered a slot); customer portal with invite links, own appointments, self-cancel |
| Team and access | Three roles: **owner** (admin), **manager**, **staff**; owner-only user management (create, edit, set password, deactivate); every user can change their own password |
| Live and installable | SignalR live updates between open workspaces; PWA with offline page and a welcome screen; business logo upload |

### Who can do what

| | Owner | Manager | Staff |
|---|---|---|---|
| Customers, appointments, waitlist, recovery, dashboard | yes | yes | yes |
| Create and edit services and team members | yes | yes | read-only |
| Business name, working hours, logo | yes | read-only | read-only |
| User management (`/app/users`) | yes | no | no |

The server enforces this on every request; the UI only mirrors it. A role change or deactivation ends that user's session at once.

## Repository layout

| Path | What |
|---|---|
| `backend/` | .NET 10 minimal API: `NafaFlow.Domain` -> `Application` -> `Infrastructure` -> `API`, plus `NafaFlow.Migrations` (delivery only, builds `efbundle.exe`) |
| `frontend/` | React 19, TypeScript, Tailwind 4, Vite 8 PWA (TanStack Query, react-hook-form + zod, Radix) |
| `database/` | `schema/NNN_*.sql` (the only schema authority), `Apply-Database.ps1`, SQL verification probes |
| `contracts/openapi.yaml` | The API contract, version 1.7.0, 59 operations (backend-owned) |
| `deployment/` | Package build and IIS installer, API verification suites, SignalR check |
| `docs/` | Backend, frontend, database, deployment and contract documentation |
| `.claude/skills/` | Project conventions used while building (API, layering, database-first, IIS, design) |

## Run it locally

Needs: .NET SDK 10, Node 22+, SQL Server (Express is fine) as `.\SQLEXPRESS`, PowerShell.

```powershell
# 1. database (creates NafaFlow, applies every script once)
./database/Apply-Database.ps1 -Server '.\SQLEXPRESS'

# 2. API on http://localhost:5080 (Development). Optional demo data: see database/seeds/README.md
dotnet run --project backend/src/NafaFlow.API --urls http://localhost:5080

# 3. web app on http://localhost:5173 (proxies /api to 5080)
cd frontend; npm ci; npm run dev
```

Register a business on the sign-in page: the first user becomes its owner.

## Test it

The API is tested end to end against a real SQL Server with PowerShell suites (run them on a development or `NafaFlow_Test_*` database, they create synthetic tenants):

| Suite (`deployment/scripts/`) | Checks | Covers |
|---|---|---|
| `Smoke-Test.ps1` | 40 | register, book, cancel, recover, dashboard |
| `Verify-Edges.ps1` | 64 | roles, tenancy, races, offer expiry |
| `Verify-Portal.ps1` | 92 | customer portal, invites, isolation |
| `Verify-Risk.ps1` | 77 | cancellation risk and patterns |
| `Verify-Payment.ps1` | 50 | paid / not paid |
| `Verify-WorkingHours.ps1` | 62 | per-business working hours |
| `Verify-CustomerStatus.ps1` | 56 | customer active / inactive |
| `Verify-UserManagement.ps1` | 106 | roles, user management, change password |
| `Verify-Logo.ps1` | 69 | business logo |
| `realtime/Verify-Realtime.mjs` | 52 | SignalR live updates |

All of them passed on the final build (commands and parameters: [`docs/BACKEND.md`](docs/BACKEND.md#run-test-verify)). Also checked:
runtime OpenAPI equals the checked-in contract (`deployment/scripts/compare_openapi.py`), schema probes in `database/verification/`,
`dotnet build` with 0 warnings, frontend `tsc`, `eslint` and `npm run build` clean. There are no .NET unit tests or browser e2e tests in this repository.

## Deploy it (IIS, one domain)

```powershell
# build machine: frontend + API + efbundle.exe -> one zip
./deployment/scripts/Publish-NafaFlow.ps1            # deployment/artifacts/NafaFlow-<commit>-win-x64.zip (+ .sha256)

# the VM (elevated), from the extracted zip
./scripts/Install-NafaFlow.ps1 -PackagePath . -PublicBaseUrl https://your.domain `
    -HostName your.domain -HttpsPort 443 -CertThumbprint <thumbprint>
```

The VM needs IIS, the .NET 10 Hosting Bundle and SQL Server as the default instance (`.`). It does not need the SDK, Node or `sqlcmd`:
`database\efbundle.exe` creates the `NafaFlow` database and applies only the missing schema scripts, and `appsettings.Production.json`
points at `Server=.` with Windows authentication (no password stored). Full procedure, settings, rollback and troubleshooting:
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Documentation map

| Document | Read it for |
|---|---|
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Build the package, install on IIS, configuration, HTTPS, database, rollback, go-live checklist |
| [`docs/BACKEND.md`](docs/BACKEND.md) | Layers, request pipeline, concurrency, recovery algorithm, risk rules, live updates, roles, configuration, test commands |
| [`docs/FRONTEND.md`](docs/FRONTEND.md) | Routes, source layout, brand, API integration, accessibility, per-feature notes, known gaps |
| [`docs/DATABASE.md`](docs/DATABASE.md) | Schema scripts, constraints, how to change the schema, how `efbundle.exe` is produced |
| [`docs/DEVELOPMENT_CONTRACT.md`](docs/DEVELOPMENT_CONTRACT.md) | Numbered behaviour rules and the contract changelog (1.0.0 to 1.7.0) |
| [`contracts/openapi.yaml`](contracts/openapi.yaml) | Machine-readable API contract |
| [`database/seeds/README.md`](database/seeds/README.md) | Optional synthetic demo data |

## Security in brief

HttpOnly SameSite cookies and CSRF tokens on every unsafe request, per-tenant isolation (composite foreign keys plus tenant filters;
foreign ids answer 404), rate limits, security headers with a same-origin CSP, offer and invite tokens stored only as SHA-256 hashes,
passwords hashed with ASP.NET Core Identity, an application database login limited to `db_datareader` + `db_datawriter`. No secret is
stored in the repository: seed passwords and any SQL password come from the host environment.

## Status and known limits

Verified on a development machine; **not yet verified on a real IIS host** (HTTPS binding, WebSockets and the Hosting Bundle, `Server=.` against a real default instance).

Not built: customers requesting bookings in the portal for staff to approve (designed, not implemented), notification settings and sounds,
per-weekday or per-staff working hours, email or SMS sending (offer and invite links are shared by hand), portal password reset and email verification.
More in [`docs/BACKEND.md`](docs/BACKEND.md#known-limitations-and-notes) and [`docs/FRONTEND.md`](docs/FRONTEND.md).

All people, businesses and customers in demo data and tests are synthetic. No license has been chosen yet.
