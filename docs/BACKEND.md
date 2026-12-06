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
  NafaFlow.API             composition root: Program.cs, endpoint groups, auth/CSRF/rate limit/headers, Problem Details,
                           Realtime/ (SignalR hub `LiveHub` and its `IRealtimeNotifier` implementation)
  NafaFlow.Migrations      delivery only, not referenced by the API: embeds database/schema/*.sql as EF migrations to build efbundle.exe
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
security headers/CSP -> static files (`wwwroot`) -> rate limiter -> **hub origin check (`/hubs/live` only)** -> authentication -> authorization -> **antiforgery check on
unsafe `/api` methods** -> endpoints (`/api/v1/*` and the SignalR hub `/hubs/live`) -> `/api/{**path}` 404 Problem Details -> SPA fallback (`index.html`, GET/HEAD only).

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

## Live updates (SignalR)

Open staff workspaces refresh without polling. When a mutation commits, the server pushes a content-free signal to every open
workspace of **that business only**; the client then re-fetches through the normal authenticated API. The signal is not data.

**Contract (what the frontend codes against)**

| | |
|---|---|
| Endpoint | `/hubs/live` (same origin; ASP.NET Core SignalR, JSON protocol; transports WebSockets with automatic long-polling fallback, no SSE) |
| Auth | the existing `nafaflow.auth` cookie, policy `Member` (owner and staff). Anonymous or forged cookie -> `401` on negotiate and on the upgrade |
| Group | on connect the connection joins `business:{BusinessId}` taken from the validated principal (claim `bid`); client input is never read |
| Server -> client | one method, `changed`, with the payload `{ "topic": "appointments" \| "recovery" \| "waitlist" \| "dashboard" \| "customers" \| "catalog" }`. No ids, names or customer data |
| Client -> server | none (the hub has no callable methods) |

JavaScript client: `new HubConnectionBuilder().withUrl('/hubs/live').withAutomaticReconnect().build()`, then
`connection.on('changed', ({ topic }) => invalidate(topic))`. After a reconnect the client should invalidate everything once,
because events during the gap are not replayed (the signal is a hint, the API is the source of truth).

**Which mutation pushes which topics** (`Application/Realtime.cs`, `RealtimeTopics`)

| Mutation | Topics |
|---|---|
| appointment create / cancel / complete / no-show; offer create; recovery close; public offer decline | `appointments`, `recovery`, `dashboard` |
| public offer accept | `appointments`, `recovery`, `waitlist`, `dashboard` |
| expired offers/cases persisted lazily on a read path | `recovery`, `dashboard` |
| waitlist create / update / withdraw | `waitlist`, `recovery` |
| customer create | `customers` |
| customer update (names show in other lists) | `customers`, `appointments`, `waitlist`, `recovery` |
| service / staff create; business update | `catalog` |
| service / staff update (names, archiving revokes offers) | `catalog`, `appointments`, `waitlist`, `recovery` |

Public offer accept/decline notify the owning business: the business id comes from the offer row, not from the (cookie-less) caller.

**How it is built**

- `IRealtimeNotifier` (Application) is implemented by `SignalRRealtimeNotifier` (API) over `IHubContext<LiveHub>`. Infrastructure services
  only see the interface. `BusinessTransaction.RunAsync(..., ct, topics)` pushes **after `CommitAsync`**, i.e. after the transaction
  and the `sp_getapplock` tenant lock are released; services without a tenant transaction (customer create/update, service/staff/
  business create, waitlist create) push right after `SaveChanges`.
- A failed push never fails or rolls back the request: the notifier catches everything, bounds the send to 3 s, ignores the request's
  cancellation token (the data is already committed) and logs only the exception type, never a payload or message.
  A rejected mutation (validation, 404, 409) or a rolled-back transaction pushes nothing.
- Topics are validated against a fixed list; unknown topics are never sent.

**Security**

- The hub requires authorization and is rate limited per client address (`live` policy, default 600 requests/minute because long-polling
  clients issue many requests; override with `NafaFlow__Realtime__RateLimitPerMinute`).
- No wildcard CORS and no CORS middleware (same origin). The hub additionally refuses any browser `Origin` that is not the site's own host,
  the host of `NafaFlow__PublicBaseUrl` (the Vite dev origin `http://localhost:5173` by default) or one listed in
  `NafaFlow__Realtime__AllowedOrigins__n`, with `403` before authentication runs. Requests without an `Origin` header (non-browser clients)
  still need the auth cookie. The cookie is `SameSite=Lax`, so it is not sent on cross-site WebSocket upgrades either.
- CSRF is unchanged: the antiforgery check still guards every unsafe `/api` request. `POST /hubs/live/negotiate` is outside `/api`,
  needs the auth cookie and changes no server data (it only allocates a connection), so it takes no `X-CSRF-TOKEN`. The hub has no
  methods a forged request could invoke.
- `CloseOnAuthenticationExpiration` is on: a connection ends when the 8 h auth cookie expires. The cookie is revalidated against the
  database (active account, role) when a connection is **opened**, not continuously; an account deactivated mid-session keeps an idle
  connection that can only receive content-free signals, and every re-fetch it triggers is rejected with 401.
- Receive size is capped at 4 KB (clients only send the handshake and pings), detailed errors are off.

**Operational limits.** Groups live in process memory: one instance per database (as already required for the key ring and rate
limiter). Scaling out needs a backplane (not built). Under IIS the **WebSocket Protocol** feature must be installed, otherwise clients
fall back to long polling (works, but one held request per open workspace); see `DEPLOYMENT.md`. The built-in CSP uses
`connect-src 'self'`, which modern browsers apply to `ws:`/`wss:` on the same host; if a very old browser blocks it, add the site's
`wss://` origin to `NafaFlow__ContentSecurityPolicy`.

## Business logo

A business owner can upload, replace and remove the business logo; owner and staff see it in the workspace and customers see it on
the public offer page. Everything a logo needs is in four layers: `Domain/LogoImage.cs` (magic-byte detection, 512 KB limit),
`Application/BusinessLogo.cs` (`IBusinessLogoService`, 413/415 exceptions, `logoVersion`), `Infrastructure/Services/BusinessLogoService.cs`
and `API/Endpoints/LogoEndpoints.cs`. Schema: `database/schema/003_business_logo.sql` (`dbo.BusinessLogos`).

| Operation | Who | Result |
|---|---|---|
| `PUT /api/v1/business/logo` (`uploadBusinessLogo`) | owner; staff get 403 | `multipart/form-data`, exactly one file part named `file`, `X-CSRF-TOKEN` like every unsafe call. 200 with the `Business` (new `logoVersion`) |
| `GET /api/v1/business/logo` (`getBusinessLogo`) | owner or staff of that business | the image bytes, 404 when there is none |
| `DELETE /api/v1/business/logo` (`deleteBusinessLogo`) | owner | 204, idempotent |
| `GET /api/v1/public/offers/{token}/logo` (`getPublicOfferLogo`) | anyone holding a valid offer token | the offering business's logo, 404 when it has none |

`Business.logoVersion` (also inside `GET /auth/me` and the login/register sessions) is the first 16 hex characters of the logo's SHA-256, or
`null`; use it as `?v=` on the image URL to bust caches (the server ignores the parameter). `PublicOffer.hasLogo` tells the offer page
whether to request the image at all.

**Limits and error codes.** PNG, JPEG and WebP only, at most 524288 bytes (512 KB). 413 when larger (also when the request is larger than
the file plus 16 KB of multipart framing, rejected before it is parsed), 415 when the bytes are not one of the three types or the request is
not `multipart/form-data`, 400 for an empty body, an empty file part, a missing `file` part, any other part name or a malformed
multipart body, 401 anonymous, 403 staff on write. A rejected upload never changes the stored logo.
Behind IIS the request filter in `deployment/config/web.config` (`maxAllowedContentLength="1048576"`, 1 MB) applies first: a body over 1 MB is
answered by IIS itself (404.13, not Problem Details); anything between 528 KB and 1 MB reaches the API and gets the 413 above. PUT and DELETE
must not be intercepted by the IIS WebDAV module (`PUT /business` already depends on this).

**Why it is built this way.**

- *No SVG, no GIF.* SVG is XML that can carry `<script>` and event handlers; a logo served from our own origin would run it. Only raster
  formats are accepted, and the same three types are the only values the database `CHECK` allows.
- *Magic bytes, never the client's word.* The type is decided from the file's own bytes (PNG signature + `IHDR`, JPEG `FF D8 FF`, RIFF/`WEBP`
  + `VP8 `/`VP8L`/`VP8X`). The file name and the part's `Content-Type` are ignored, so a script renamed to `logo.png` is a 415, and a JPEG
  uploaded as `evil.svg` is stored and served as `image/jpeg`.
- *Safe delivery.* Every logo response carries the server-detected `Content-Type`, `X-Content-Type-Options: nosniff` and
  `Content-Disposition: inline; filename=logo`, so the browser cannot reinterpret it as HTML or script. The CSP (`img-src 'self' data:`) already
  allows same-origin images.
- *Stored in SQL Server, not on disk.* One `varbinary(max)` row per business keeps the logo inside the database backup/restore and the same
  tenant model; there is no upload folder to secure, no path to traverse and no file left behind after a restore. 512 KB at one row per business is
  small. The table's `CHECK` constraints (type, `DATALENGTH <= 524288`, `Sha256 = HASHBYTES('SHA2_256', Data)`) back up the API checks; the
  logo bytes are only read for the image endpoints, never for `GET /business` (that query reads the 32-byte hash only).
- *Tenant scope.* The owner/staff routes take the business from the validated principal; the public route takes it from the offer token's
  business and never returns an id. `BusinessId` is the table's primary key, so there is at most one logo per business and no way to address
  another business's row.

**Caching.** Owner/staff `GET`: `Cache-Control: private, max-age=0, must-revalidate`, a strong `ETag` (`"<sha256 hex>"`) and `304` for a matching
`If-None-Match` (`*`, weak prefixes and lists tolerated). Public `GET`: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, same
`nosniff`/inline headers and an `ETag`, no 304 (the offer page is never cached).

**Public route rules.** Same as `getPublicOffer`: unknown or malformed token 404, revoked offer 409, expired offer 410 (lazy expiry is
applied first), pending/accepted/declined are served; the `public` rate limit (120/min per client address) applies. The logo route never
mutates offer state.

**Concurrency.** No tenant `sp_getapplock`: renaming the business does not use it either and the logo is independent of the schedule. The upsert
is `UPDATE`, then `INSERT` when no row was updated; two concurrent first uploads race on the primary key and the loser retries once as an
update (a second collision would be a 409). Last writer wins.

**Verification.** `database/verification/002_verify_business_logo.sql` (run by `Run-Verification.ps1` after the base schema checks) asserts the
table shape and runs rolled-back negative probes (oversized, empty, SVG/GIF/HTML/empty/unknown content types, mismatched hash, orphan
business, duplicate row, delete of a business that has a logo; each must fail with the expected error number and constraint name).
`deployment/scripts/Verify-Logo.ps1` drives the HTTP behaviour with synthetic images generated in the script: owner upload of PNG/WebP/JPEG,
byte-identical download, headers, ETag/304, staff 403 on write and 200 on read, tenant isolation, 413/415/400 cases (600 KB, 512 KB + 1,
SVG, text bytes named `.png`, GIF, truncated WebP, empty body, empty and misnamed part, JSON body), replace, delete, the public offer logo
(hasLogo, headers, 404/409/410, rate limit).

**Not built.** No pixel-dimension limit and no re-encoding (a 512 KB PNG can still declare very large dimensions; browsers cap decoding
but a server-side image library would be the next step), no EXIF stripping, no malware scan, no crop/resize, no cache purge on other
servers. A logo change pushes the `catalog` live-update topic, so other open workspaces refresh the business (and its `logoVersion`) without a reload.

## Payment status (paid / not paid)

`POST /appointments/{id}/payment {paid}` (owner or staff) records whether staff marked an appointment paid. It is a **record of what staff
say happened**, not a payment: no processor, no card data, no amount other than the existing `Price` snapshot (PKR). The UI label is
"Marked paid"; nothing says "received" or "verified".

- Stored in `Appointments.PaymentStatus` (`unpaid` default, `paid`) and `PaidAtUtc` (UTC). Database CHECKs: paid exactly when `PaidAtUtc` is set,
  the timestamp has UTC offset 0, only the two status values exist (`005_appointment_payment.sql`, probes in `database/verification/003_verify_appointment_payment.sql`).
- Runs inside the per-business `BusinessTransaction` (same tenant lock as complete/no-show) and pushes the `schedule` live-update topic.
- Idempotent: repeating the current state returns the appointment unchanged and keeps the first `PaidAtUtc`. Marking paid on a cancelled
  appointment is 409; marking unpaid is always allowed. Completed, no-show and confirmed appointments may all be marked paid (a deposit or a
  no-show fee is a real case).
- `AppointmentDto` gains `paymentStatus` and `paidAtUtc`; the customer portal's `PortalAppointmentDto` gains read-only `paymentStatus` only (no timestamp).
- `deployment/scripts/Verify-Payment.ps1` drives the HTTP behaviour (see below). Dashboard figures are unchanged: `recoveredBookingValue`
  is still an estimate of booked value, not revenue received.

## Working hours (per business)

Each business has one daily window (`Businesses.WorkStartMinute` / `WorkEndMinute`, PKT wall-clock minutes; default 09:00-21:00, so existing
businesses were unchanged by `006_business_working_hours.sql`). The owner edits it with `PUT /business/working-hours {start, end}`; staff can read
it (`Business.workStart` / `workEnd` on `GET /business` and the session) but not write. The only rule that reads it is the one that already
existed: `POST /appointments` rejects an appointment that is not fully inside the window (an appointment may end exactly at closing, and at
24:00 when the window closes at 24:00). Changing the window never touches existing appointments, offers or recovery cases, so a business that
shortens its day keeps its earlier bookings. Replacement bookings made from a recovery offer reuse the cancelled slot and are not re-checked.
**Not built:** per-weekday hours, days closed, breaks, per-staff hours, holidays. `deployment/scripts/Verify-WorkingHours.ps1` drives the behaviour.

## Roles and user management

Three roles per business (`Users.Role`, `008_user_roles.sql`), enforced twice: by authorization policies on the routes and by a guard inside the service
(`RequireOwner`, `RequireManager`), so a service called from somewhere else cannot skip the check.

| Capability | owner (admin) | manager | staff |
|---|---|---|---|
| Users: list, create, update role / status / name, set a password | yes | 403 | 403 |
| Business settings: name, working hours, logo | yes | 403 | 403 |
| Services and team roster: create, replace | yes | yes | 403 |
| Customers, appointments, payment marking, waitlist, recovery, portal invites, dashboard, insights | yes | yes | yes |
| Reads of services, team roster and business | yes | yes | yes |
| Change own password | yes | yes | yes |

Policies in `Program.cs`: `Member` (owner, manager, staff), `Manager` (owner, manager), `Owner`. The signed-in cookie is revalidated on every request
against the database (role and active flag), so a role change or deactivation applies at the user's next request: the old session gets 401 and the user signs
in again with the new role. `UserService` runs every write under the tenant lock and re-checks inside the lock that the acting user is still an active owner.
Nobody can change their own role or deactivate themself (409), which keeps at least one active owner in every business; a second owner can demote the first.
Passwords are hashed with ASP.NET Core Identity's hasher and never returned. The owner sets an initial password (nothing is emailed) and the user changes it
with `POST /auth/change-password` (rate limited like login).

**Not built:** an email invite or password-reset link (there is no outbound channel), forcing a password change at first sign-in, ending a user's open sessions
when their password is reset (only a role change or deactivation does), linking a login account to a bookable team member (`/staff`), per-permission custom roles,
an audit trail of who changed what, two-factor sign-in. `deployment/scripts/Verify-UserManagement.ps1` drives the behaviour.

## Customer status (active / inactive)

`Customers.IsActive` (`007_customer_active.sql`, default 1, so existing customers are unchanged) is set with the existing `PUT /customers/{id}`
(`isActive`; omitted keeps the current status) by the owner or staff, and `GET /customers?active=true|false` filters. `POST /customers` creates active
customers unless `isActive: false` is sent. The update runs under the tenant lock, so a booking cannot slip in between the check and the change.

| Area | Rule for an inactive customer |
|---|---|
| Deactivating | 409 while the customer has upcoming `confirmed` appointments; history (appointments, waitlist entries, cases) is kept |
| Booking (`POST /appointments`) | 400 on `customerId` ("This customer is inactive.") |
| Waitlist | new entry, or moving an entry onto them: 400 on `customerId`; an existing waiting entry stays editable |
| Recovery | not a candidate (`ComputeCandidatesAsync`); a pending offer is revoked at accept time (409 "no longer available", no appointment) |
| Portal | new invite, invite summary and accept are 409; the business is hidden from `/portal/me`, appointments from `/portal/appointments`, cancel is 404. Reactivating restores all of it; the portal account itself is never changed |
| Cancellation risk and dashboard | unchanged (history still counts) |

**Not built:** unlinking a portal account, deactivating a portal account (only the per-business customer), bulk status changes, an audit trail of who
changed the status. `deployment/scripts/Verify-CustomerStatus.ps1` drives the behaviour.

## Configuration

Environment variables use `__` as the section separator. Nothing here is a secret except the connection string (when it
carries a password) and the seed passwords: keep them in the host's environment, never in a file in the repository.

| Variable | Default | Meaning |
|---|---|---|
| `ASPNETCORE_ENVIRONMENT` | `Production` | `Development` enables `/openapi/v1.json` and the Windows-auth connection string |
| `ConnectionStrings__DefaultConnection` | `Server=.` in `appsettings.Production.json`; `.\SQLEXPRESS` in `appsettings.Development.json` | SQL Server connection string; the variable overrides the files |
| `NafaFlow__PublicBaseUrl` | `http://localhost:5173` | origin used to build `offerUrl` (**set to the public origin in production**) |
| `NafaFlow__OfferExpiryMinutes` | 15 | offer lifetime |
| `NafaFlow__AuthRateLimitPerMinute` / `PublicRateLimitPerMinute` | 30 / 120 | rate limits per client address |
| `NafaFlow__LockTimeoutMs` | 10000 | tenant lock wait |
| `NafaFlow__Realtime__RateLimitPerMinute` | 600 | requests per minute and client address to `/hubs/live` (negotiate, upgrade, long-poll) |
| `NafaFlow__Realtime__AllowedOrigins__0..n` | empty | extra full browser origins allowed to open the hub (never `*`); the site itself and `PublicBaseUrl` are always allowed |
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
./deployment/scripts/Verify-Logo.ps1 -OwnerEmail <o> -OwnerPassword <pw> -StaffEmail <s> -StaffPassword <pw>   # business logo (demo owner + staff of one business)
./database/verification/Run-Verification.ps1 -Server '.\SQLEXPRESS'        # schema probes on a throwaway test database
./deployment/scripts/Verify-Payment.ps1 -Database <db> -OwnerEmail <o> -OwnerPassword <pw> -StaffEmail <s> -StaffPassword <pw>   # paid / not paid
./deployment/scripts/Verify-WorkingHours.ps1 -Database <db> -OwnerEmail <o> -OwnerPassword <pw> -StaffEmail <s> -StaffPassword <pw>   # per-business working hours
./deployment/scripts/Verify-Portal.ps1 -Database <db>                      # customer portal (invites, isolation, cancel, roles); optional -RateLimitedUrl, -ApiLog
./deployment/scripts/Verify-CustomerStatus.ps1 -Database <db> -OwnerEmail <o> -OwnerPassword <pw> -StaffEmail <s> -StaffPassword <pw>   # customer active / inactive
./deployment/scripts/Verify-UserManagement.ps1 -Database <db> -OwnerEmail <o> -OwnerPassword <pw> -StaffEmail <s> -StaffPassword <pw>   # roles and user management
cd deployment/scripts/realtime; npm ci; node Verify-Realtime.mjs --base http://localhost:5080   # SignalR live updates (see below)
./deployment/scripts/Publish-NafaFlow.ps1                                  # one package + zip: web app, API, efbundle.exe (see DEPLOYMENT.md)
```
`Verify-Portal.ps1` uses `sqlcmd` fixtures scoped to its own rows (past appointment, expired invite), so pass the same database the API uses
(`NafaFlow` or `NafaFlow_Test_*`); `-RateLimitedUrl` points to a second instance started with `NafaFlow__AuthRateLimitPerMinute=5`;
`-ApiLog` is the API's stdout log, asserted to contain no invite token, customer email or password.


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
- Login accounts are created by the owner through `POST /users` (see Roles and user management); the demo seed still creates one owner and one staff user.
- **Customer portal limits**: no password reset or email verification (no email infrastructure), no unlinking; invite links are shared manually. See the "Customer portal" section of `DEVELOPMENT_CONTRACT.md`. Apply `database/schema/004_customer_portal.sql` (`Apply-Database.ps1` does) before running a build that includes the portal; a customer cancellation does not publish live updates unless the realtime hook is added in `AppointmentCancellation`.
- Lazy expiry means an offer only changes state when something reads or writes the tenant; the public link and the dashboard
  both trigger it, so users never see a stale state. When a read path persists such an expiry it also pushes a live update
  (`recovery`, `dashboard`), so other open workspaces refresh once; the follow-up read finds nothing stale, so there is no loop.
- **Live updates**: `deployment/scripts/realtime/Verify-Realtime.mjs` (Node, `@microsoft/signalr` 10.0.11, pinned and locked) asserts that
  anonymous and forged-cookie connections get 401, a foreign `Origin` gets 403, a tenant A connection receives `changed` after a mutation
  in A and nothing after a mutation in B, on both WebSockets and long polling, that the public offer accept reaches only the owning
  business, that a staff user can connect, that payloads contain only `topic`, and that the hub rate limit answers 429. It creates
  disposable tenants: run it against a development or test database only. Not verified: behaviour behind a real IIS site (the WebSocket
  Protocol feature, ARR or a TLS-terminating proxy), because no IIS host was available; and a push failure injected in the notifier
  (covered by code, not by a test).
- `recoveredBookingValue` is an estimate of booked value. No payments exist in this product.
- Multi-instance hosting is safe for correctness (the lock is in the database) but the Data Protection key ring and the rate
  limiter's counters are per machine; use one instance, or a shared key path, for the demo.

## Skills used

The backend conventions are recorded as project skills in `.claude/skills/` (`nafa-backend-clean-architecture`,
`nafa-sqlserver-dbfirst`, `nafa-api-engineering`, `nafa-iis-deployment`). They were written from the practices applied while
building this backend, so they reflect what the code does rather than steering it beforehand. No third-party skill was
installed for the backend.
