# NafaFlow backend

.NET 10 / ASP.NET Core minimal API on SQL Server, database-first with EF Core 10. Machine-readable contract:
[`contracts/openapi.yaml`](../contracts/openapi.yaml); clarified behaviour: [`DEVELOPMENT_CONTRACT.md`](DEVELOPMENT_CONTRACT.md);
schema: [`DATABASE.md`](DATABASE.md); hosting: [`DEPLOYMENT.md`](DEPLOYMENT.md).

## Layers

```
backend/src
  NafaFlow.Domain          pure rules, no packages: Statuses, SchedulingRules (working hours, overlap), RecoveryScoring, CancellationRisk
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

## Cancellation risk (rule-based, explainable)

A deterministic score for **confirmed appointments that have not started yet**, so staff can see which bookings are
more likely to be lost. It is a set of hand-written rules with additive points and a list of reasons, in the same style as
the recovery ranking. It is **not** AI, machine learning or a trained model, and nothing in the product or API may call it that.
Code: `Domain/CancellationRisk.cs` (pure scoring), `Infrastructure/Services/CancellationRiskService.cs` (queries),
endpoints `listAppointmentRisk` and `getCancellationPatterns` (owner and staff, read-only, scoped to the signed-in business).

**Inputs.** All from the business's own appointments with a known outcome (`cancelled`, `noShow`, `completed`) that start in
the last 365 days (`LookbackDays`); `confirmed` ones are excluded because their outcome is unknown. A cancelled appointment
counts even when its slot is still in the future. Weekday and hour are PKT (fixed UTC+05:00).

| Input | Meaning |
|---|---|
| customer cancelled / noShow / completed | the customer's own counts in this business |
| booking lead time | `startAtUtc - createdAtUtc`, whole days (rounded down) |
| slot history | finished and cancelled counts for the same weekday + start hour |
| service history | finished and cancelled counts for the same service |

**Formula** (reasons are listed in this order; each ends with its signed points):

| Term | Points |
|---|---|
| Earlier cancellations by the customer | +10 each, at most 3 counted (max +30) |
| Earlier no-shows by the customer | +15 each, at most 2 counted (max +30) |
| Booked 14 or more days ahead / 7 to 13 days ahead | +10 / +5 |
| Slot cancelled at least 50% / 30% of its finished appointments (needs 5 or more finished) | +15 / +8 |
| Service cancelled at least 40% / 20% of its finished appointments (needs 5 or more finished) | +10 / +5 |
| Reliable history: 3 or more completed and no cancellations or no-shows | -10 |

`score` is the sum clamped to 0-100 (the largest possible sum is 95). `level`: **low** below 25, **medium** 25-49, **high** 50 or
more. If no term applies the reason is "No risk signals in the available history." with score 0. Percent thresholds use
integer arithmetic, so 30% of 10 is exactly on the line and counts.

**Not enough history.** No number is produced (`state = notEnoughHistory`, `score` and `level` are `null`, one explanatory
reason) when all three hold: the customer has no usable evidence (fewer than 2 finished appointments and no cancellation or
no-show), the slot has fewer than 5 finished appointments, and the service has fewer than 5. A customer with a single no-show
is scored (that no-show is evidence); a customer with one completed visit and nothing else is not.

**Patterns** (`getCancellationPatterns`): finished appointments over the same 365 days, as counts and cancellation rate
(`cancelled / total x 100`, 2 decimals) by weekday (always 7 entries, Monday first), by start hour and by service (only
buckets with data), an `overall` bucket, and `topSlots` (up to five weekday + hour slots with the highest cancellation rate among
slots with 5 or more finished appointments, for example "Tuesday 15:00"). Each bucket has `enoughData` (5 or more finished);
the UI should show thin buckets as indicative only. Cancellation **reason text is never read, mined or returned**.

**Limits, stated plainly**
- The weights and thresholds are hand-set starting points, **not fitted to or validated against outcomes**. Do not describe
  the score as a probability. Tune them after real data exists.
- There is **no customer-confirmation signal** in the schema (no reminders, replies or confirmation links), so "has the customer
  confirmed" cannot be an input. Every `confirmed` appointment only means "booked and not cancelled".
- Small or new businesses mostly get `notEnoughHistory`; that is the intended honest answer, not an error.
- A cancellation is counted whoever initiated it (the schema does not record that), and no weighting for short-notice versus
  early cancellation is applied. Replacement appointments created by recovery count like any other booking.
- History older than 365 days is ignored. There is no seasonality, holiday or weather handling.
- No sensitive attributes are used; names, phone numbers and notes are never inputs. The score is informational: it does not
  block bookings, change offers, or contact anyone.
- History is aggregated in memory per request (bounded by the 365-day window); fine for a salon-sized tenant, to be moved
  into SQL aggregation if a tenant ever has hundreds of thousands of rows.

**Frontend integration note.** `GET /api/v1/appointments/risk?fromUtc=...&toUtc=...&page=1&pageSize=100` (both dates required,
window under 90 days, `toUtc` exclusive; a window in the past is an empty list; refetch after a cancel or a new booking).
Cookie session only, no CSRF header (GET). One item per confirmed future appointment, ordered by start:

```json
{ "items": [ {
    "appointmentId": "...", "customerId": "...", "customerName": "Customer A (Zoya)", "serviceName": "Hair Styling",
    "staffName": "Ayesha", "startAtUtc": "2026-12-08T09:00:00Z", "endAtUtc": "2026-12-08T10:00:00Z", "bookedAtUtc": "2026-12-06T06:00:00Z",
    "risk": { "state": "scored", "score": 35, "level": "medium",
              "reasons": ["Earlier cancellations by this customer: 2 +20", "Earlier no-shows by this customer: 1 +15"] } },
  { "appointmentId": "...", "...": "...",
    "risk": { "state": "notEnoughHistory", "score": null, "level": null,
              "reasons": ["Not enough history: this customer has 0 finished appointment(s) and neither this slot nor this service has 5 yet."] } }
  ], "totalCount": 2, "page": 1, "pageSize": 100 }
```

Badge rules: `state = scored` -> show `level` (low / medium / high) with `score` and the `reasons` in a tooltip or detail row;
`state = notEnoughHistory` -> a neutral "Not enough history" badge **without any number**. Join to the calendar on `appointmentId`.
The label should say "cancellation risk" and may say "rule-based"; never "AI", "ML", "predicted" or a percentage chance.
`reasons[]` are display strings built on the server, so do not parse them; use `score`, `level` and `state` for logic.

**Verification.** `deployment/scripts/Verify-Risk.ps1` (77 checks) creates disposable tenants, inserts known finished history
with SQL, and asserts exact scores and reasons for every term and boundary (25 and 50 level lines, caps, the 5-appointment
sample size, 30% exactly, not-enough-history), tenant isolation, staff access, anonymous 401, range validation, paging, that
reads do not modify rows, and that cancellation reason text never appears in a response.

### Not built (roadmap) and why

| Idea | Status | Reason |
|---|---|---|
| Multi-branch / cross-city waitlist | not built | the schema has one `Business` per tenant and no branches or cities; it needs a branch table, branch-scoped staff, services and slots, and a redesign of tenant scoping and the recovery matching |
| Waitlist auto-fill with an optional discount | not built | prices are a snapshot taken at booking and there is no pricing or discount engine; a discount would also change what `recoveredBookingValue` and the dashboard mean. Needs a product decision on price rules first |
| Smart reminder-timing suggestions | not built | no reminder, message, delivery or confirmation data exists, so any "best time to remind" would be invented |
| "Ask twice" / earlier-ask ordering from risk | not built | no customer-confirmation or reminder channel exists to ask through; the score is shown to staff only and does not reorder recovery candidates or send anything |
| Predicting cancellation from confirmation status | not built | confirmation status does not exist in the data (see limits above) |
| Reason categories / text mining of cancel reasons | deliberately not built | reasons are free text; no mining or categorisation is done, so insights use only counts by weekday, hour and service |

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
./deployment/scripts/Verify-Risk.ps1                                       # cancellation risk + patterns (needs sqlcmd for history fixtures)
./database/verification/Run-Verification.ps1 -Server '.\SQLEXPRESS'        # schema probes on a throwaway test database
```

`Verify-Risk.ps1` inserts its history rows with `sqlcmd` into its own freshly registered synthetic tenants only, refuses any database
other than `NafaFlow` or `NafaFlow_Test_*`, and also does not clean up.

`Verify-Edges.ps1` needs the demo seed (for the staff account) and a second API instance with
`NafaFlow__OfferExpiryMinutes=0` on another port (`-ShortExpiryUrl`) to test expiry. Both scripts create their own
uniquely named synthetic tenants and do not clean them up; run them against a development or test database only.
Raise the rate limits (`NafaFlow__AuthRateLimitPerMinute`) when running them repeatedly in one minute.

Checks run before hand-off: 40/40 smoke checks and the full edge suite on the final build; the schema verification on a clean
`NafaFlow_Test_<runId>` database; runtime `/openapi/v1.json` compared with the checked-in contract (37 operations, operation
ids, parameters and success codes identical); `dotnet list package --vulnerable --include-transitive` clean; Release
`dotnet publish` succeeds.

Re-run after adding cancellation risk (contract 1.1.0, 39 operations), on a Debug build of the committed sources: smoke 40/40,
edge suite 64/64 (with a disposable staff account), `Verify-Risk.ps1` 77/77, schema verification passed, runtime OpenAPI and
contract identical (39 operations), `dotnet build` 0 warnings and 0 errors in Debug and Release. The vulnerability scan and
`dotnet publish` were not repeated for this addition (no package or publish change).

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
