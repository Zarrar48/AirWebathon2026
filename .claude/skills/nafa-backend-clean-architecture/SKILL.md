---
name: nafa-backend-clean-architecture
description: Use when adding or changing NafaFlow backend code (.NET 10 API, services, validation, error mapping). Explains the four layers, where each kind of code goes, the endpoint recipe and how to verify the layering.
---

# NafaFlow backend: clean architecture

## Layers and the dependency rule
`Domain <- Application <- Infrastructure <- API` (arrows point at what is depended on, never the other way).

| Layer | Contains | Must not contain |
|---|---|---|
| `NafaFlow.Domain` | status constants, `SchedulingRules`, `RecoveryScoring` (pure functions) | any package, EF, HTTP, DateTime.Now |
| `NafaFlow.Application` | DTO records, `Validate.*`/`ErrorBag`, `AppException` types, service interfaces, options | EF Core, ASP.NET types |
| `NafaFlow.Infrastructure` | `NafaFlowDbContext` + `Persistence/Generated` (scaffolded), services, `RecoveryEngine`, `BusinessTransaction`, seeder | `HttpContext`, endpoint code |
| `NafaFlow.API` | `Program.cs`, `Endpoints/*`, cookie/CSRF/rate-limit/headers, `AppExceptionHandler` | business rules, direct `DbContext` use |

## Recipe: add an endpoint
1. Change the contract first (`contracts/openapi.yaml`, bump `docs/DEVELOPMENT_CONTRACT.md` changelog): path, `operationId`, schemas, every status code.
2. Add request/response records to `Application/Dtos.cs`. Request members are **nullable** (`bool? IsActive`) so a missing field is a 400, not a silent default.
3. Add the method to the service interface (`Application/Abstractions.cs`) and implement it in `Infrastructure/Services`.
4. Validate with `ErrorBag` and `Validate.*` **before** touching the database; throw `ValidationException` (400), `NotFoundException` (404), `ConflictException` (409), `GoneException` (410), `ForbiddenException` (403). Never return strings or custom error shapes.
5. Map the route in `API/Endpoints/*.cs` inside the `/api/v1` group, with `.WithName("<operationId>")` and the right policy (`Member` or `Owner`).
6. Mutations that read-then-write shared schedule state go through `BusinessTransaction.RunAsync` (see `nafa-api-engineering`).

## Conventions
- Tenant: every query filters `BusinessId` from `ICurrentUserAccessor.Require()`; references from a body are looked up inside the tenant (missing -> 404, inactive -> 400).
- Time: inject `engine.Now()` style clocks, never `DateTime.Now`; store UTC `datetimeoffset(0)`; PKT is fixed UTC+05:00.
- Ids: `Guid.CreateVersion7()`. Money: `decimal`, PKR. No floating point for money.
- EF navigation names from the scaffold are ambiguous: join on id columns instead of navigating.
- Queries that EF cannot translate (left join + record constructors) project into a small private class, then map in memory.
- Comments explain *why* (invariants, races), not what the line does.

## Verify
```powershell
dotnet build backend/NafaFlow.slnx -c Release          # expect 0 warnings, 0 errors
# layering: these must print nothing
Select-String -Path backend/src/NafaFlow.Domain/*.cs, backend/src/NafaFlow.Application/*.cs -Pattern 'EntityFrameworkCore|AspNetCore|HttpContext'
Select-String -Path backend/src/NafaFlow.API/Endpoints/*.cs -Pattern 'NafaFlowDbContext'
python deployment/scripts/compare_openapi.py            # API running in Development; contract and runtime must match
./deployment/scripts/Smoke-Test.ps1; ./deployment/scripts/Verify-Edges.ps1 -StaffEmail <e> -StaffPassword <p>
```
