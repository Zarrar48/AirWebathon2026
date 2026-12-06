# NafaFlow backend

.NET 10 / ASP.NET Core minimal API on SQL Server, database-first with EF Core 10. Machine-readable contract:
[`contracts/openapi.yaml`](../contracts/openapi.yaml); clarified behaviour: [`DEVELOPMENT_CONTRACT.md`](DEVELOPMENT_CONTRACT.md);
schema: [`DATABASE.md`](DATABASE.md); hosting: [`DEPLOYMENT.md`](DEPLOYMENT.md).

## Layers

```
backend/src
  NafaFlow.Domain          pure rules, no packages: Statuses, SchedulingRules (working hours, overlap), RecoveryScoring
  NafaFlow.Application     DTOs, validation (ErrorBag, Validate.*), AppException family, service interfaces, options
  NafaFlow.Infrastructure  EF Core DbContext (scaffolded), services, RecoveryEngine, BusinessTransaction, DemoSeeder
  NafaFlow.API             composition root: Program.cs, endpoint groups, auth/CSRF/rate limit/headers, Problem Details
```

Dependencies point inwards: Domain <- Application <- Infrastructure <- API. Endpoints contain no business rules; they bind a
request, call one application service and shape the result. Infrastructure never references API types: the current user comes
through `ICurrentUser`, implemented in the API from the auth cookie claims.

| Concern | Where |
|---|---|
| Endpoints, operation ids | `NafaFlow.API/Endpoints/*.cs` (every route has `WithName(operationId)` matching the contract) |
| Errors -> Problem Details | `AppExceptionHandler` (`Http/HttpSupport.cs`); `AppException` subclasses carry the status (400/401/403/404/409/410) |
| Validation | `Application/Validation.cs`; DTO request records use nullable members so a missing field is a 400, not a default |
| Tenant scope | every query filters `BusinessId` from the signed-in user; ids from the body are verified inside the tenant (404 otherwise) |
| Transactions and locking | `Infrastructure/Services/BusinessTransaction.cs` |
| Recovery logic | `Infrastructure/Services/RecoveryEngine.cs` (+ `RecoveryService`, `PublicOfferService`) |

IDs are `Guid.CreateVersion7()` (time-ordered). All timestamps are UTC `datetimeoffset(0)` and serialised as
`yyyy-MM-ddTHH:mm:ssZ`. Business time is PKT, fixed at UTC+05:00, working hours 09:00-21:00.

## Request pipeline (order matters)

forwarded headers (only if `KnownProxies` set) -> exception handler -> status-code Problem Details -> HSTS (non-Development) ->
security headers/CSP -> static files (`wwwroot`) -> rate limiter -> authentication -> authorization -> **antiforgery check on
unsafe `/api` methods** -> endpoints -> `/api/{**path}` 404 Problem Details -> SPA fallback (`index.html`, GET/HEAD only).

Authorization runs before the antiforgery check, so an anonymous or wrong-role caller sees 401/403 and an authenticated caller
without a token sees 400.

## Concurrency and the threat model

Two staff members, or a customer on a public link and a staff member, can race for the same slot. Every mutating operation
runs in `BusinessTransaction.RunAsync(businessId, work)`:

1. open one database transaction (no retrying execution strategy, so the lock and work are never replayed);
2. `sp_getapplock @Resource = 'NafaFlow:business:{id}', @LockMode = 'Exclusive', @LockOwner = 'Transaction'`, timeout
   `NafaFlow__LockTimeoutMs` (default 10 000). A negative result becomes **409** "schedule is busy, retry";
3. normalise lazily (persist elapsed offers and cases), re-read state **inside** the lock, check rules, write, commit.

The lock is per tenant, so tenants never block one another, and it is released with the transaction. Database constraints are
the second line of defence if code ever misses a case: unique filtered indexes make a second pending offer, second accepted
offer, second replacement or second case for one original appointment impossible (see `DATABASE.md`). A unique-violation
(2601/2627) maps to 409.

Verified by `deployment/scripts/Verify-Edges.ps1` with real parallel requests: accept vs manual booking (exactly one wins),
three parallel accepts (same appointment, one replacement), parallel bookings of one slot (one 201, one 409).

| Threat | Mitigation |
|---|---|
| Cross-tenant access | `BusinessId` on every row, composite tenant FKs, per-request filter, body references checked in-tenant -> 404 |
| Customer portal isolation | separate cookie scheme + `Customer` policy; account-rooted queries (exact linked `(BusinessId, CustomerId)`); foreign ids -> 404; tested in `Verify-Portal.ps1` |
| Portal invite abuse | single-use, 72 h, SHA-256 only stored, existing account needs its password, auth/public rate limits, token redacted from errors and logs |
| Offer link guessing | 32 random bytes (base64url, 43 chars); only SHA-256 stored; unknown/malformed -> 404; rate limited |
| Offer link leaking data | public payload has no customer data or internal ids; the Problem Details `instance` is redacted to `/api/v1/public/offers/{token}` |
| CSRF | `X-CSRF-TOKEN` required on every POST/PUT (cookie + header, bound to the principal); SameSite=Lax cookie |
| Session theft | HttpOnly cookie, `Secure` over HTTPS, 8 h absolute, user re-validated on every request |
| Brute force / abuse | fixed-window rate limits by client address: auth 30/min, public 120/min (configurable) |
| Double booking | tenant lock + overlap checks + unique indexes; adjacent slots allowed (half-open intervals) |
| Secrets | none in the repo; connection string, seed credentials and key path come from environment variables |
| Information disclosure | Problem Details never contain stack traces or SQL text; `Cache-Control: no-store` on `/api` |

## Recovery algorithm

**Score** (`Domain/RecoveryScoring.cs`, deterministic, no model, no sensitive attributes):

```
score = 50  service matches
      + 20  available for the whole slot
      + 10  preferred staff equals the slot's staff
      + 10  priority is high
      + min(10, floor(hours on waitlist / 24))
```

`reasons[]` lists every term that applied (for example `Service match +50`). Candidates are sorted by score descending, then
waitlist `createdAt` ascending, then id. Eligible means: entry `waiting`, consent given, same service, availability window
fully covering the slot, no preferred staff or the slot's staff, not the customer who cancelled, not already offered for this
case, and not busy with another confirmed or completed appointment in the slot. The preferred-staff term only scores when a
preferred staff is set. An inactive service or staff, a started slot, a case that is not open/offered or a busy staff member
produces an empty list, not an error.

**Offer lifecycle**: `pending -> accepted | declined | expired | revoked`. Expiry is `min(now + 15 min, slot start)`, applied
lazily (no background worker; `expired` is persisted by the next read or write under the lock). Accept books one replacement
(original service, staff, slot and price snapshot), marks the entry `booked`, the case `recovered`, revokes the entry's other
pending offers and closes other open cases that overlap the slot as `manualFill`.

**Case states**: `open -> offered -> recovered | expired | closed`; decline, expiry and withdrawal reopen the case while the
slot is in the future. Cancelling a replacement closes its case (`replacementCancelled`) and opens a new one; a no-show
replacement closes as lost (`replacementNoShow`). Rules per clarified decision are in `DEVELOPMENT_CONTRACT.md`.

## Dashboard formulas

Window `[fromUtc, toUtc)` on the original appointment start, at most 90 days, all money in PKR `decimal`, computed server-side
from persisted rows on every request (nothing is cached).

| Field | Definition |
|---|---|
| `confirmedBookingValue` / `confirmedCount` | confirmed appointments in the window: sum of price / count |
| `completedBookingValue` | completed appointments: sum of price |
| `cancelledValue` / `cancelledCount` | cancelled appointments: sum of price / count |
| `atRiskValue` / `openCaseCount` | cases `open` or `offered`: sum of the original price / count |
| `recoveredBookingValue` / `recoveredCaseCount` | cases `recovered` whose replacement is confirmed or completed: sum of the replacement price / count. Estimated booked value, **not** payment |
| `realizedRecoveredValue` | the recovered amount whose replacement is `completed` |
| `lostValue` | cases `expired` or `closed`, excluding `manualFill` and `replacementCancelled` (no double counting): sum of the original price |
| `eligibleCaseCount` | cases cancelled before the slot start, excluding `replacementCancelled` |
| `recoveryRate` | `recoveredCaseCount * 100 / eligibleCaseCount`, rounded to 2 decimals; `0` when nothing is eligible |

## Configuration

Environment variables use `__` as the section separator. Nothing here is a secret except the connection string (when it
carries a password) and the seed passwords: keep them in the host's environment, never in a file in the repository.

| Variable | Default | Meaning |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` | `Development` enables `/openapi/v1.json` and the Windows-auth connection string |
| `ConnectionStrings__DefaultConnection` | none | SQL Server connection string |
| `NafaFlow__PublicBaseUrl` | `http://localhost:5173` | origin used to build `offerUrl` (**set to the public origin in production**) |
| `NafaFlow__OfferExpiryMinutes` | 15 | offer lifetime |
| `NafaFlow__AuthRateLimitPerMinute` / `PublicRateLimitPerMinute` | 30 / 120 | rate limits per client address |
| `NafaFlow__LockTimeoutMs` | 10000 | tenant lock wait |
| `NafaFlow__RequireSecureCookies` | false | force `Secure` cookies (set true behind HTTPS) |
| `NafaFlow__DataProtectionKeyPath` | `%LOCALAPPDATA%\NafaFlow\keys` | key ring directory (set explicitly under IIS) |
| `NafaFlow__KnownProxies__0..n` | empty | trusted reverse-proxy addresses for forwarded headers |
| `NafaFlow__ContentSecurityPolicy` | built-in same-origin policy | override only if the frontend needs more |
| `NafaFlow__DemoSeedEnabled` + `NafaFlow__DemoSeed__*` | false | synthetic demo tenant, see `database/seeds/README.md` |

## Run, test, verify

```powershell
./database/Apply-Database.ps1 -Server '.\SQLEXPRESS'                        # create/upgrade NafaFlow
dotnet run --project backend/src/NafaFlow.API --urls http://localhost:5080  # API (Development)
./deployment/scripts/Smoke-Test.ps1                                        # register -> cancel -> recover -> dashboard (40 checks)
./deployment/scripts/Verify-Edges.ps1 -StaffEmail <staff> -StaffPassword <pw>   # roles, tenancy, races, expiry
./database/verification/Run-Verification.ps1 -Server '.\SQLEXPRESS'        # schema probes on a throwaway test database
./deployment/scripts/Verify-Portal.ps1 -Database <db>                      # customer portal (invites, isolation, cancel, roles); optional -RateLimitedUrl, -ApiLog
```

`Verify-Portal.ps1` uses `sqlcmd` fixtures scoped to its own rows (past appointment, expired invite), so pass the same database the API uses
(`NafaFlow` or `NafaFlow_Test_*`); `-RateLimitedUrl` points to a second instance started with `NafaFlow__AuthRateLimitPerMinute=5`;
`-ApiLog` is the API's stdout log, asserted to contain no invite token, customer email or password.

`Verify-Edges.ps1` needs the demo seed (for the staff account) and a second API instance with
`NafaFlow__OfferExpiryMinutes=0` on another port (`-ShortExpiryUrl`) to test expiry. Both scripts create their own
uniquely named synthetic tenants and do not clean them up; run them against a development or test database only.
Raise the rate limits (`NafaFlow__AuthRateLimitPerMinute`) when running them repeatedly in one minute.

Checks run before hand-off: 40/40 smoke checks and the full edge suite on the final build; the schema verification on a clean
`NafaFlow_Test_<runId>` database; runtime `/openapi/v1.json` compared with the checked-in contract (37 operations, operation
ids, parameters and success codes identical); `dotnet list package --vulnerable --include-transitive` clean; Release
`dotnet publish` succeeds.

## Known limitations and notes

- **No automated .NET unit tests** in `backend/`: tests belong to the QA owner (`tests/`). Behaviour is covered by the two
  PowerShell suites against a real SQL Server.
- **OpenAPI request bodies**: the checked-in contract declares an optional `{}` body on six body-less POSTs (complete,
  no-show, withdraw, logout, public accept/decline); the runtime generator omits it. The server ignores any body, so both an
  empty body and `{}` work. The checked-in file is authoritative.
- **Dependency pin**: `System.Security.Cryptography.Pkcs` is pinned to 10.0.13 in `NafaFlow.Infrastructure` because the version
  pulled in by `Microsoft.Data.SqlClient` 6.1.6 (9.0.11) carries two published advisories (GHSA-846f-f764-76mx,
  GHSA-2fmv-rv2c-59x7). Remove the pin once `Microsoft.Data.SqlClient` ships a patched dependency, and re-run the vulnerability
  check.
- Staff users cannot be created through the API (contract); they come from the demo seed.
- **Customer portal limits**: no password reset or email verification (no email infrastructure), no unlinking; invite links are shared manually. See the "Customer portal" section of `DEVELOPMENT_CONTRACT.md`. Apply `database/upgrades/003_customer_portal.sql` (`Apply-Database.ps1` does) before running a build that includes the portal; a customer cancellation does not publish live updates unless the realtime hook is added in `AppointmentCancellation`.
- Lazy expiry means an offer only changes state when something reads or writes the tenant; the public link and the dashboard
  both trigger it, so users never see a stale state.
- `recoveredBookingValue` is an estimate of booked value. No payments exist in this product.
- Multi-instance hosting is safe for correctness (the lock is in the database) but the Data Protection key ring and the rate
  limiter's counters are per machine; use one instance, or a shared key path, for the demo.

## Skills used

The backend conventions are recorded as project skills in `.claude/skills/` (`nafa-backend-clean-architecture`,
`nafa-sqlserver-dbfirst`, `nafa-api-engineering`, `nafa-iis-deployment`). They were written from the practices applied while
building this backend, so they reflect what the code does rather than steering it beforehand. No third-party skill was
installed for the backend.
