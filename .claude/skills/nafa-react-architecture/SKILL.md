---
name: nafa-react-architecture
description: Conventions for NafaFlow's React 19 + TypeScript + TanStack Query code. Use when adding a feature module, endpoint, query, mutation, form or route under frontend/src.
---

# NafaFlow React architecture

## Layout
`src/features/<name>/` owns pages and feature components. Shared UI is `src/components/{ui,forms,feedback,brand}`. Transport is `src/services/{http,api,queries}.ts`. Types mirror the v1.0 contract in `src/types/api.ts`. Zod schemas are in `src/schemas`. Routes are lazy in `src/routes/router.tsx`.

## Data
- All HTTP goes through `services/http.ts`. It holds the CSRF token in memory (never storage), sends `X-CSRF-TOKEN` on writes, raises `ApiError` carrying Problem Details, and never retries a mutation.
- Add an endpoint in `api.ts`, a key and hook in `queries.ts`, and invalidate with `useInvalidateOperations` after anything that changes appointments, waitlist, recovery or dashboard numbers.
- Public routes (`/offer/:token`, login, register) pass `skipUnauthorizedHandler` so a 401 does not bounce the visitor.
- Polling (12 s) only while an offer is pending.

## Forms
React Hook Form + zod 4. Use `valueAsNumber`, not `z.coerce`. Map server errors with `applyServerErrors(error, setError, knownFields)`; it returns false when nothing mapped, so show the Problem `detail` in the form alert. Local date/time fields are PKT and converted with `pktToIso`.

## Auth
`AuthProvider` owns the `['session']` query. Redirects after login go through `safeRedirect` (only `/app...`). Logout and 401 call `dropPrivateCache`, never `queryClient.clear()` (it races the login redirect).

## Rules
- TypeScript strict, no `any`. Use `import type` (verbatimModuleSyntax).
- The offer URL is shown once in component state. Never put it in storage, query cache or logs.
- No mock code outside `src/mocks`; `main.tsx` loads it behind `import.meta.env.DEV`.
