---
name: nafa-api-engineering
description: Use when designing or changing NafaFlow API behaviour - contract-first routes, Problem Details errors, cookie auth + CSRF, validation order, tenant locking for races, idempotent public offer endpoints, rate limits and token handling.
---

# NafaFlow API engineering

## Contract first
`contracts/openapi.yaml` is authoritative (37 operations under `/api/v1`). Behaviour that the contract leaves open is decided in `docs/DEVELOPMENT_CONTRACT.md`. Frontend and QA code against these two files, so change them **before** the code, and keep `operationId` equal to the endpoint's `WithName`. `python deployment/scripts/compare_openapi.py` detects drift.

## Errors
Problem Details (`application/problem+json`) for every failure: 400 validation (with `errors` per field), 401, 403, 404, 409, 410, 429. `AppExceptionHandler` maps `AppException`s; unexpected exceptions become a generic 500 with no stack or SQL text. Unknown `/api/*` routes are a JSON 404, never the SPA shell.
Validation order: **400 body -> 404 references -> 400 business rules -> 409 state/scheduling conflicts**.

## Auth and CSRF
Cookie `nafaflow.auth` (HttpOnly, SameSite=Lax, 8 h absolute); the user is re-validated on every request (deactivation and role changes apply immediately). Roles: `owner`, `staff` (policies `Owner`, `Member`). Every POST/PUT (including login, register, logout and the public accept/decline) needs `X-CSRF-TOKEN` from `GET /auth/csrf`; tokens are bound to the principal, so refetch after login/register/logout. Authorization is evaluated before the CSRF check (401/403 stay meaningful). Rate limits by client address: auth routes 30/min, public offer routes 120/min.

## Races: one lock per tenant
Anything that reads schedule state and then writes it runs in `BusinessTransaction.RunAsync(businessId, ...)`:
`sp_getapplock('NafaFlow:business:{id}', Exclusive, Transaction)` -> normalise (lazy expiry) -> **re-read inside the lock** -> check -> write -> commit. A lock timeout is a 409 ("schedule is busy"). No retrying execution strategy, no automatic retries of mutations. Unique-index violations are caught and mapped to 409. Public accept re-checks slot, consent, activity and overlaps inside the lock and is idempotent: repeating it returns the same confirmation.

## Secrets in links
Offer tokens: 32 random bytes, base64url (43 chars), stored only as SHA-256. The plain URL is returned once at creation. Public payloads carry no customer data or internal ids. Problem `instance` for token routes is redacted. Never log a token.

## Verify
```powershell
./deployment/scripts/Smoke-Test.ps1                       # happy path + CSRF/401/404 behaviour
./deployment/scripts/Verify-Edges.ps1 -StaffEmail <e> -StaffPassword <p>   # roles, tenancy, races (parallel requests), expiry
python deployment/scripts/compare_openapi.py              # contract vs runtime
```
New rule in a concurrent path? Add a **parallel** request case to `Verify-Edges.ps1`; a sequential test cannot prove a lock.
