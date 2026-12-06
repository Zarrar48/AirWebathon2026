# NafaFlow Development Contract v1.3 (backend-owned)

Authoritative machine-readable contract: [`contracts/openapi.yaml`](../contracts/openapi.yaml) (OpenAPI 3.0.3, 54 operations, base `/api/v1`).
The shared prompt contract is the baseline; this file records where the implementation made a choice the prompt left open.
Any change needs a version bump here and in `openapi.yaml`, and agreement recorded by the QA/integration owner.

## Runtime
| Item | Value |
|---|---|
| API (dev) | `http://localhost:5080`, run: `dotnet run --project backend/src/NafaFlow.API --urls http://localhost:5080` |
| Frontend (dev) | `http://localhost:5173`, Vite proxies `/api` to the API |
| Database | SQL Server `NafaFlow` (tests: `NafaFlow_Test_<runId>`), created by `database/Apply-Database.ps1` |
| Runtime OpenAPI | `/openapi/v1.json` (Development only); checked-in file is authoritative |

Environment (never commit secrets): `ASPNETCORE_ENVIRONMENT`, `ASPNETCORE_URLS`, `ConnectionStrings__DefaultConnection`,
`NafaFlow__PublicBaseUrl`, `NafaFlow__OfferExpiryMinutes` (15), `NafaFlow__DemoSeedEnabled` (false),
`NafaFlow__DemoSeed__OwnerEmail|OwnerPassword|StaffEmail|StaffPassword`, `NafaFlow__AuthRateLimitPerMinute` (30),
`NafaFlow__PublicRateLimitPerMinute` (120), `NafaFlow__LockTimeoutMs` (10000), `NafaFlow__RequireSecureCookies` (false),
`NafaFlow__DataProtectionKeyPath`, `NafaFlow__KnownProxies` (array), `NafaFlow__ContentSecurityPolicy`.

## Auth, CSRF, cookies
- Cookie `nafaflow.auth`: HttpOnly, SameSite=Lax, 8h absolute, non-persistent, `Secure` when the request is HTTPS (always when `RequireSecureCookies=true`).
- Every request re-validates the account (exists, active, same role): deactivation and role changes apply immediately.
- `GET /auth/csrf` sets cookie `nafaflow.csrf` and returns `{csrfToken}`. Send it as `X-CSRF-TOKEN` on **every** POST/PUT (login, register, logout, public accept/decline included).
  Tokens are bound to the current principal: fetch a new one after register, login and logout.
- Missing/invalid CSRF token -> **400** Problem Details, no state change. Authorization is evaluated first: unauthenticated -> 401 and wrong role -> 403 even without a token.
- Roles: `owner` = everything; `staff` cannot create/edit services, staff or the business (403). Staff provisioning is via the dev seed only.
  **v1.1 adds a third principal, `customer`** (agreed with the team lead), used only by the customer portal below. It is not a value of the staff `Role` and never appears in `Users`.
- Rate limits (per client address, fixed 1-minute window): register/login and public offer routes. Rejected -> 429 with `Retry-After`.

## Clarified decisions (where the prompt left room)
1. **Body references outside the tenant** (customerId, staffId, serviceId, preferredStaffId) return **404**, same as path ids. Inactive service/staff -> **400** with a field error.
2. **Booking** rejects: past start (400), outside 09:00-21:00 PKT or crossing midnight (400), staff overlap or customer overlap among confirmed/completed (409). Adjacent slots are allowed (half-open intervals).
3. **Validation order**: 400 body validation, then 404, then 400 business rules, then 409 state/scheduling conflicts.
4. **Cancel** requires a non-empty `reason` (<=500). Repeating cancel returns 200 with the same case. Completed/noShow -> 409. Cancelling a replacement closes its prior case `closed` (`replacementCancelled`) and opens a new case for the replacement.
5. **Complete / no-show** need a confirmed appointment whose start has passed (else 409). A no-show replacement closes its case `closed` (`replacementNoShow`), counted as lost, no new case.
6. **Candidates** are empty (not an error) when the case is not open/offered, the slot already started, service/staff is inactive, or the staff is busy in the slot.
7. **Offers**: 409 when a pending offer exists, the case is not `open`, the requested entry is not an eligible candidate, or there are no candidates. Expiry = `min(now + OfferExpiryMinutes, original start)`. The `offerUrl` is returned once; only SHA-256(token bytes) is stored. Tokens are 43-char base64url; anything else is 404.
8. **Public accept** (all under the tenant lock, re-read inside): `accepted` -> 200 same confirmation; `declined`/`revoked` -> 409; `expired` -> 410 (expiry persisted); slot/entry/consent/active/overlap failure -> 409 and the offer is revoked. Success books one replacement with the original service, staff, slot and price snapshot, marks the entry booked and the case recovered, revokes the entry's other pending offers and closes other open cases overlapping the slot (`manualFill`).
9. **Public decline**: `declined` -> 200 (idempotent); `accepted`/`revoked` -> 409; `expired` -> 410. Case reopens (`open` while the slot is in the future, else `expired`); the waitlist entry stays `waiting`; the next offer skips every previously offered candidate.
10. **Public GET**: pending/accepted/declined -> 200; expired -> 410; revoked -> 409; unknown/malformed -> 404. Payload has no customer data and no internal ids.
11. **Lazy expiry**: every relevant read/mutation first persists elapsed offers (`expired`) and cases (`open` again while future, `expired` once the slot starts) under the tenant lock. No background worker is required.
12. **Manual fill**: any booking that overlaps an open/offered case's slot on the same staff closes that case (`closed`, `manualFill`) and revokes its pending offer. Such cases are excluded from `lostValue`.
13. **Archive** (`isActive=false` on service/staff): 409 when future confirmed appointments exist; otherwise archived and affected pending offers revoked (cases reopen; inactive resources are never eligible).
14. **Waitlist**: `consentToContact` is required (no default); `priority` defaults to `normal`; `availableToUtc` must be in the future; `PUT` only for `waiting` entries without a pending offer (409); `withdraw` is idempotent, revokes a pending offer, 409 for `booked`.
15. **Lock timeout** (`sp_getapplock` negative result) -> 409 "schedule is busy, retry". Mutations are never retried automatically.
16. **Dashboard** window `[fromUtc, toUtc)`, max 90 days, both required (400 otherwise); formulas are in `docs/BACKEND.md`. `recoveredBookingValue` is estimated booked value, not payment.
17. Unknown `/api/*` routes return Problem Details 404 (never the SPA shell). Problem `instance` for offer routes is redacted to `/api/v1/public/offers/{token}`.
18. **Cancellation risk** (`GET /appointments/risk`, `GET /insights/cancellation-patterns`; owner and staff, read-only, tenant-scoped): `fromUtc` and `toUtc` are both required on the risk list (same 90-day window rule as the dashboard); only confirmed appointments that have not started are returned, so a past window is an empty 200. `risk.state` is `scored` or `notEnoughHistory`; `score` and `level` are null for `notEnoughHistory` (never a fabricated number). The score is deterministic and rule-based, not AI/ML; formula, inputs and limits are in `docs/BACKEND.md`. There is no customer-confirmation signal in the data, so none is used. The patterns endpoint covers the last 365 days and never reads cancellation reason text.

19. **Business logo** (`PUT/GET/DELETE /business/logo`, `GET /public/offers/{token}/logo`): PNG, JPEG or WebP only, recognised from the file bytes (never the client Content-Type or file name), at most 524288 bytes (413 larger, 415 other type or not `multipart/form-data`, 400 empty or missing `file` part). Owner writes (staff 403), owner and staff read their own business's logo, the public offer page reads the offering business's logo through the token (same 404/409/410/429 rules as `getPublicOffer`). `Business.logoVersion` (nullable content hash) and `PublicOffer.hasLogo` are additive fields. Details in `docs/BACKEND.md`.
20. **Payment status** (`POST /appointments/{id}/payment`, body `{paid: bool}` required, owner or staff): records what staff say happened. `paymentStatus` is `unpaid` (default for every appointment, new and existing) or `paid`; `paidAtUtc` is stamped when marked paid and cleared when marked unpaid. Repeating the current state is 200 and changes nothing (the original `paidAtUtc` is kept). A cancelled appointment cannot be marked paid (409); marking it unpaid is allowed. Missing or non-boolean `paid` is 400; an id from another business is 404. No payment processing, no card data: the UI says "Marked paid", never "payment received". Customers see `paymentStatus` read-only on `PortalAppointment`. A change pushes the `schedule` live-update topic.
21. **Working hours** (`PUT /business/working-hours`, owner only; staff 403): body `{start, end}` strictly `HH:mm`, quarter-hour steps, `end` may be `24:00`, window at least 60 minutes, `start` < `end`; otherwise 400 with `start`/`end` field errors. The window applies to every new appointment (`POST /appointments` returns 400 on `startAtUtc` when the appointment is not fully inside it, including an end past closing). It is the business's own PKT wall-clock window, one per business (no per-weekday hours yet). Existing appointments, offers and recovery cases are never changed by an edit. `Business.workStart` / `workEnd` come with `GET /business` and the session. Repeating the current window is 200. A change pushes the same live-update topic as renaming the business.

## Customer portal (v1.1)
Customers get their own login so they stay on the platform, see their own appointments for the business that invited them and can cancel upcoming ones.
- **Invite-based linking, not email self-registration.** There is no email verification, so open registration would let anyone claim someone else's email and read their appointments. An owner/staff member calls `POST /customers/{id}/portal-invite` (tenant-scoped, CSRF, 404 outside the tenant). It returns `{inviteUrl, expiresAtUtc}` **once**: a 32-byte base64url token valid for 72 hours and usable once; only its SHA-256 is stored. A newer invite replaces an unused older one; a customer that already has a portal account answers 409. **Nothing is sent**: the business shares the link manually, so the UI says "Invite link ready", never "sent".
- **Accept** (`GET /portal/invites/{token}` summary, `POST .../accept`): unknown or malformed token 404, used 409, expired 410, rate limited. The summary exposes only the business name, the customer's first name and whether an email is required. Accept needs `password` (10-128 chars) and `email` only when the customer has none. A global `CustomerAccount` is created (normalized email unique) or re-used and linked to that one Customer row (one link per customer; one account may be linked to customers of several businesses, each business invites separately). Re-using an existing account **requires its existing password** (401 otherwise, the invite stays usable): an invite never sets or replaces the password of an existing account. Accept signs the customer in.
- **Separate session.** Cookie `nafaflow.portal` (HttpOnly, SameSite=Lax, 8h, non-persistent, path `/api/v1/portal`), claim role `customer`, authentication scheme `CustomerPortal`, revalidated on every request. Policy `Customer` accepts only that scheme and role. On `/api/v1/portal/*` the staff cookie is ignored (401) and the customer cookie is never sent to, or accepted by, staff endpoints (401/403). One browser can hold both sessions.
- **CSRF on `/portal/*`**: fetch the token from `GET /portal/auth/csrf` (bound to the portal identity, not the staff one) and fetch a new one after accept/login/logout. `X-CSRF-TOKEN` is required on every portal POST (400 otherwise).
- **Own appointments only.** `GET /portal/appointments?scope=upcoming|past|all` is rooted in the account's links: the join requires the exact linked `(BusinessId, CustomerId)`, so another customer, or a Customer row of another business with the same email that was never linked, never matches. Fields: id, business name, service, staff first name, start/end (UTC), price, currency, status, `canCancel` (confirmed and in the future). No notes, no other customers, no internal ids.
- **Customer cancel** (`POST /portal/appointments/{id}/cancel {reason}`): reason 1-450 chars; the appointment must belong to a linked Customer row (404 otherwise, never 403); only confirmed and upcoming (409 otherwise); repeating is idempotent (200, first reason kept). It runs the same code as the staff cancel (`AppointmentCancellation`) under the same per-tenant `sp_getapplock`, opens the recovery case and stores the reason as `Cancelled by customer: <reason>` so owners see who cancelled and why in `cancelReason`.
- Login failures are a uniform 401; the unknown-account path performs a dummy password verification. Login and accept use the existing `auth` rate limit, invite lookup the `public` limit. Problem Details `instance` redacts `/api/v1/portal/invites/{token}`. Logs carry no tokens, emails or passwords (checked by `Verify-Portal.ps1 -ApiLog`).
- **Not in this slice** (no email infrastructure): password reset, email verification, unlinking, customer-created bookings. Because emails are unverified, someone who pre-registers an account for another person's email can make that person's later accept fail (401) until they know the password; they cannot read anything of that person's. There is no recovery path for that case until password reset exists.

## Response headers
All `/api/*` responses: `Cache-Control: no-store`. All responses: `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, CSP (`default-src 'self'`, no external hosts). The logo image responses (`getBusinessLogo`, `getPublicOfferLogo`) set their own `Cache-Control` (see rule 19 and `docs/BACKEND.md`); everything else under `/api/*` stays `no-store`.

## Change log
| Version | Change |
|---|---|
| 1.0.0 | Initial contract, 37 operations. |
| 1.1.0 | Additive: `listAppointmentRisk` (`GET /appointments/risk`) and `getCancellationPatterns` (`GET /insights/cancellation-patterns`), 39 operations. No existing operation changed. |
| 1.2.0 | Additive: `uploadBusinessLogo`, `getBusinessLogo`, `deleteBusinessLogo` (`/business/logo`) and `getPublicOfferLogo` (`/public/offers/{token}/logo`); `Business.logoVersion` and `PublicOffer.hasLogo` fields; logo responses override `Cache-Control` as described in `BACKEND.md`. 43 operations. |
| 1.3.0 | Customer portal: role `customer`, 9 operations (`createPortalInvite`, `getPortalInvite`, `acceptPortalInvite`, `getPortalCsrfToken`, `portalLogin`, `portalLogout`, `getPortalSession`, `listPortalAppointments`, `cancelPortalAppointment`), 3 tables (`004_customer_portal.sql`). Additive: no existing operation changed. |
| 1.4.0 | Additive: `setAppointmentPayment` (`POST /appointments/{id}/payment`, body `{paid}`), `paymentStatus` (`unpaid`\|`paid`) and `paidAtUtc` on `Appointment`, read-only `paymentStatus` on `PortalAppointment`, table columns in `005_appointment_payment.sql`. 53 operations. |
| 1.5.0 | Additive: `updateBusinessWorkingHours` (`PUT /business/working-hours`, owner only, body `{start, end}` as `HH:mm`), `Business.workStart` / `workEnd` (default `09:00` / `21:00`), table columns in `006_business_working_hours.sql`. The booking rule "within working hours" now uses the business's own window. 54 operations. |
