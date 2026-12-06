# NafaFlow Frontend

React 19 + TypeScript (strict) + Tailwind 4 + Vite 8 PWA for the cancellation-to-recovered-revenue demo.
Owner: Machine 1 (frontend). Code lives in `frontend/`. This file is the handoff for QA and for the backend machine.

Hard deadline: 12:00 PKT, 6 Dec 2026.

## 1. What is built

| Area | Routes | Notes |
|---|---|---|
| Public | `/` landing, `/login`, `/register`, `/offer/:token` | Landing has a live recovery panel and a calculator. Offer page is `noindex`. |
| Workspace | `/app/dashboard`, `calendar`, `appointments`, `waitlist`, `recovery`, `recovery/:id`, `customers`, `services`, `staff`, `settings` | Sidebar on desktop, bottom nav and drawer on mobile. Owner-only actions are hidden for staff. |
| Recovery hub | `/app/recovery`, `/app/recovery/:id` | Ranked candidates with score breakdown, one-click offer, one-time link, live status, offer history, close case. |
| Brand | `src/assets/brand/concepts/*`, `public/icons/*` | Official logo plus three earlier concepts, favicon, PWA icons. |

Not built (no API for it): WhatsApp or any message sending (NafaFlow only creates the link; the owner shares it), payments, recurring appointments, multi-location.

## 2. Commands

Node 22 or newer.

```powershell
cd frontend
npm ci
npm run dev          # http://localhost:5173
npm run typecheck    # tsc -b
npm run lint         # eslint .
npm run build        # typecheck + production build into frontend/dist
npm run preview      # serves dist on :4173 (use this to test the service worker)
npm run icons        # regenerate logo SVGs and PWA PNGs
```

Backend hand-off: `npm ci && npm run build`, then publish `frontend/dist` to the API's `wwwroot` (the backend `Publish-NafaFlow.ps1` copies it). The app is served from `/`, calls the API at `/api/v1` on the same origin, and needs the SPA fallback to `index.html` for non-API paths.

## 3. Environment

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | API base. Same origin in production. |
| `VITE_USE_MOCKS` | `false` | Dev-only stateful synthetic API (MSW). A production build throws if this is `true`. |
| `VITE_PROXY_TARGET` | `http://localhost:5080` | Vite dev server proxy for `/api`. |

Copy `frontend/.env.example` to `frontend/.env.local`. `.env.local` is git-ignored.

### Running against the real API

1. Create a scratch database and apply `database/Apply-Database.ps1` to it.
2. Start the API with `NafaFlow__DemoSeedEnabled=true`, a seed owner email and password, and `NafaFlow__PublicBaseUrl=http://localhost:5173` so offer links point at the dev server.
3. `VITE_USE_MOCKS=false`, `npm run dev`, sign in with the seeded owner. Seed data: Rose & Co Studio, services Facial and Hair Styling, staff Ayesha and Sana, customers A to D, and a waitlist where D has no consent.

## 4. Source layout

```
src/
  features/<area>/   pages and feature components
  components/{ui,forms,feedback,brand}
  services/          http.ts (CSRF, ApiError), api.ts (endpoints), queries.ts (keys, hooks, invalidation)
  types/api.ts       DTOs mirroring contracts/openapi.yaml v1.0
  schemas/           zod schemas for forms
  styles/            tokens.css (single source for design tokens), index.css
  mocks/             MSW handlers, dev only
  sw.ts              service worker
```

## 5. Brand and palette

Official palette (supplied brand sheet):

| Name | Hex | Token |
|---|---|---|
| Porcelain | `#FAF8F7` | `--nf-porcelain`, `bg-porcelain` |
| Pale Pink | `#F8E0E6` | `--nf-accent`, `bg-accent` |
| Deep Plum | `#412D3A` | `--nf-ink` and `--nf-action` |

Derived from those three: `blush #F9ECEF`, `rose #E2CBD1` (decoration only), `muted #6B5A64`, `border #E6CED5`, `border-strong #8B7E86`, `action-hover #31222C`, `surface #FFFFFF`.
Semantic (functional, outside the brand palette): success `#176747`, danger `#A52F43`, warning `#805015`, each with a soft background.

This replaced the first palette (`#F9F5F6`, `#F8E8EE`, `#FDCEDF`, `#F2BED1`, `#482737`, `#753D58`). Token names are unchanged, so no component hard-codes a colour. One consequence: ink and action are now the same plum, so links and primary buttons are told apart by underline, weight and shape rather than hue.

### Contrast (WCAG 2.x, computed)

| Foreground on background | Ratio |
|---|---|
| Plum on white / porcelain / blush / pale pink | 12.64 / 11.94 / 11.00 / 10.11 |
| Muted on white / porcelain / blush / pale pink | 6.42 / 6.06 / 5.59 / 5.13 |
| Border-strong on white / porcelain (input borders, needs 3) | 3.87 / 3.66 |
| White on plum, white on action-hover | 12.64, 15.05 |
| Porcelain on plum, pale pink on plum | 11.94, 10.11 |
| Success / danger / warning on white | 6.85 / 6.80 / 6.83 |
| Success / danger / warning on pale pink | 5.48 / 5.44 / 5.46 |
| Success / danger / warning on their soft backgrounds | 5.93 / 5.74 / 5.88 |

### Logo

The supplied artwork is used as is: `frontend/src/assets/brand/source/NafaFlow-logo.svg`, `NafaFlow-mark.svg` and `NafaFlow-app-icon.svg`. `npm run icons` reads those three files and derives the rest into `src/assets/brand/concepts/official/` (the default, chosen in `Logo.tsx` by `ACTIVE_CONCEPT`):

- horizontal, mark: the supplied files (light), plus `-dark` (plum recoloured to porcelain, for plum panels) and `-mono` (one ink, ribbon as a 28% tint);
- stacked wordmark: the supplied mark and wordmark paths recomposed, light and dark;
- favicon and `pwa-icon`: the supplied app icon (plum tile, Pale Pink ring, white mark);
- `pwa-maskable` and `apple-touch`: full-bleed plum with the same glyph scaled into the safe zone, because the OS applies its own mask (and iOS paints transparent corners black).

PNGs in `public/icons` (192, 512, maskable 512, Apple 180, favicon 32) are rasterised from those SVGs. `concept-a|b|c` are my earlier alternatives, recoloured to the new palette and kept for comparison only; they use Montserrat SemiBold outlines (SIL OFL).

## 6. API integration

- Contract: `contracts/openapi.yaml` and `docs/DEVELOPMENT_CONTRACT.md`, v1.0.
- Auth is the `nafaflow.auth` cookie. CSRF: `GET /auth/csrf`, then `X-CSRF-TOKEN` on every write. The token is kept in memory and reset after login, register and logout.
- Errors are Problem Details. Field errors (`errors: { field: [..] }`) are mapped onto form fields; everything else shows `detail`.
- All displayed times are PKT (UTC+5, no DST). Local date and time inputs are converted to UTC on send.
- `offerUrl` is returned once. The UI shows it once, in component state, and never stores it.
- Public offer (`/offer/:token`) and auth routes do not trigger the global 401 handler.
- Mutations are never retried automatically. Unknown API routes return Problem 404 and render as an error state, not as the SPA.

### Customer portal (contract 1.1)

Routes: `/portal/invite/:token` (choose a password), `/portal/login`, `/portal` (own upcoming and past appointments, cancel with a required reason). Code lives in `src/features/portal/` and `src/services/portal.ts`; DTOs are at the end of `src/types/api.ts`.

- Business side: **Customers** has a "Portal invite" action. It creates a single-use link (valid 72 hours) and shows it once with a Copy button. The wording is "Invite link ready": NafaFlow sends nothing, the business shares the link itself.
- The portal has its own cookie (`nafaflow.portal`, path `/api/v1/portal`) and its own CSRF token from `GET /portal/auth/csrf`, kept in memory and reset after accept, login and logout. It never uses the staff client, so a customer session cannot reach `/app` and a staff session is ignored on `/portal`.
- `/portal` redirects to `/portal/login` without a session (UX only, the API enforces it). Portal pages are `noindex`. The invite token is dropped from history once it is used (`replace` navigation) and is never stored.
- Customers see business, service, staff first name, time (PKT), price and status only. Cancelling asks for a reason; the owner sees it as "Cancelled by customer: ...".
- Not built: password reset, email verification, unlinking, mock-mode (MSW) handlers for the portal. Verified against the real API only.

## 7. Security and privacy

No tokens in `localStorage` or `sessionStorage`. Offer URL and customer data are not cached by the service worker (it never touches `/api` or `/offer`). Offer page is `noindex`. Redirect targets after login are restricted to `/app...`. No third-party scripts, fonts or analytics. Production build refuses mock mode and contains no MSW code.

## 8. PWA

`vite-plugin-pwa` `injectManifest` with `src/sw.ts`: precache of hashed assets, icons and `offline.html`; network-first navigations with offline fallback; update prompt (`registerType: 'prompt'`). Manifest theme `#412D3A`, background `#FAF8F7`, 192, 512 and maskable icons. Installability needs HTTPS or localhost.

## 9. Accessibility and responsiveness

Radix dialogs and menus, labelled fields with `aria-describedby` errors, focus moved to the first invalid field, status shown with icon and text as well as colour, scrollable tables are keyboard-focusable regions, `prefers-reduced-motion` honoured, skip link. Control height is 40 px on phones and smaller on desktop after the redesign (see section 13, gap 14).

## 10. Verification evidence

Done in the in-app browser (Chromium) on the dev server:

- `npm run typecheck`, `npm run lint` and `npm run build` pass. Main chunk about 458 kB, 124 kB gzip. `npm audit --omit=dev`: 0 vulnerabilities.
- **Against the real API** (seeded local database): sign-in with CSRF; dashboard; create appointment (201); create waitlist entry; cancel appointment, which opens a recovery case; ranked candidates (Customer B 93, Customer C 71, Customer D excluded for no consent); create offer; open the public link in a second tab; accept (booking reference shown); reload shows the booked state; dashboard then shows recovered value PKR 3,000. Server validation (`availableToUtc` must be in the future) and a bad login return the Problem shape the UI expects.
- **Against the dev mock**: the same flow, plus expired, declined, already-taken and network-failure states of the offer page.
- **Layout**: no horizontal page overflow on any workspace route, the landing page or the offer page at 320, 390, 768, 1024, 1440 and 1920 px (checked by script and by screenshots).

## 11. Skills and tools actually used

Project skills written for this work (in `.claude/skills/`): `nafa-frontend-premium-ui`, `nafa-react-architecture`, `nafa-design-system`, `nafa-svg-branding`, `nafa-motion-pwa`. They record the conventions above.

Tools: the in-app browser pane for visual and network checks; `sharp` for icon rasterising; `opentype.js` with `@fontsource/montserrat` to outline the wordmark; a small script for contrast ratios. Not used because unavailable in this environment: Playwright MCP, Context7, third-party Claude plugins.

## 12. Known gaps and deviations

1. **Default dashboard range is "Next 7 days", not the current week.** The demo data sits on the next business day, so the current week showed zeros. "This week" is one click away.
2. **Service worker not exercised.** The in-app browser cannot register one (a trivial probe worker failed too). Build output and precache list are correct; install, offline and update still need a check in desktop Chrome with `npm run build && npm run preview`.
3. **No unit or e2e tests in `frontend/`.** The test machine owns them. Stable hooks: `data-testid` `appointment-create`, `appointment-cancel`, `waitlist-create`, `recovery-candidates`, `offer-create`, `offer-copy`, `offer-accept`, `offer-decline`, `metric-confirmed`, `metric-at-risk`, `metric-recovered`, `metric-realized`, `metric-rate`, `metric-lost`, `metric-cancelled`.
4. **Cross-tab or private-window offer acceptance** works only against the real API. The mock keeps state in memory per page load.
5. **Waitlist table scrolls horizontally between 768 and about 1100 px.** It is inside a labelled, focusable scroll region, so nothing is cut off, but it is not as tidy as the other tables.
6. **Date inputs are tight at 320 px** in the appointments filters (the `mm/dd/yyyy` placeholder is clipped by the picker icon).
7. **Console shows one 401** on first load while signed out. It is the session probe (`GET /auth/me`) and is expected.
8. **Dark, mono and stacked logo variants are derived** by recolouring or recomposing the supplied SVGs. They are not separate artwork from the designer, so have them confirmed.
9. **Headings use a serif display stack**, while the supplied wordmark is a geometric sans. Say if headings should follow the wordmark.
10. **Dev dependency audit:** 4 moderate findings in `workbox-build` through `glob`. They affect only the build tool, not shipped code.
11. **Staff role** is enforced in the UI by hiding owner-only actions; the real-API pass was done as the owner. Server-side 403s still surface as an error message.

Items 5 and 6 describe the pre-redesign UI. The date inputs they mention were replaced by the custom date picker, and the waitlist table was not re-checked between 768 and 1100 px.

## 13. Redesign pass (6 December 2026)

Branch `feature/frontend-redesign`, local only (not pushed). Routes, API calls and the `data-testid` hooks are unchanged.

**Look.** Same palette. Corner radii are 2 px (inputs, chips) and 4 px (cards, dialogs, menus); nothing is pill-shaped. Root font size is 16 px on phones, 15 px from 640 px and 14 px from 1024 px, so more fits on a screen. Fonts are Source Serif 4 (display) and Instrument Sans (UI), self-hosted latin subsets in `src/assets/fonts`, included in the precache. Desktop uses a plum sidebar; phones use a bottom bar.

**Motion.** CSS entrances keyed by section (`nf-route`, `nf-stagger`, `nf-pop`), open and close animations for dialogs and drawers, a route progress bar, an animated sample day on the landing page and on the sign-in/register panel. Everything respects reduced motion. The old route-level `AnimatePresence` is gone; it was the cause of the flicker when switching pages.

**Custom controls** (`src/components/forms`): `Select` (Radix, with a designed empty and loading state), `DatePicker` (popover calendar), `TimePicker` (analog clock in a modal: hour, minute, OK/Cancel, honours min, max and a 15-minute grid), `Checkbox`. React Hook Form adapters: `RhfSelect`, `RhfDate`, `RhfTime`. No native select, date or time inputs remain, so any browser test that uses `selectOption` or fills a date input has to change to click the control and the option.

**Live updates.** `src/services/realtime.ts` connects to the SignalR hub `/hubs/live` (cookie auth, one group per business) and refetches the matching queries when it receives `changed` with a `topic`. The header shows "Live" while connected and "Connecting" / "Reconnecting" otherwise. The client never gives up: capped exponential back-off, restart when the tab becomes visible or the network returns, a full refetch after any gap, and a 20-second refetch of the open lists while the hub is down (so the workspace keeps moving without a reload). The `catalog` topic also refreshes the session (business name, logo, working hours). The customer portal does not use the hub (it is staff-only); it refreshes on focus.

**Business logo.** The owner can upload, replace or remove the logo in Settings, and it shows in the sidebar and on the public offer page. These parts appear only when the API reports `logoVersion` (workspace) or `hasLogo` (offer), so nothing is shown that the backend cannot serve.

**Public offer page.** Ticket-style card with an optional logo. The booking reference now uses the last 8 hex characters of the appointment id; the first 8 of a time-ordered id are almost the same for bookings made close together.

### Verification (in-app browser, local API, seeded demo tenant)

- `npm run typecheck`, `npm run lint` and `npm run build` pass. Main chunk 449 kB, 123 kB gzip.
- The whole flow was re-run through the redesigned screens: cancel, recovery case, ranked candidates (Customer B first, Customer D excluded), create offer, accept on the public page, then the dashboard shows PKR 3,000 recovered and the waitlist entry shows "Not active".
- No horizontal overflow at 320 px on any workspace route, the landing page, sign-in, register and the offer page. One real overflow was found and fixed (the pricing card button on the landing page). Spot checks by screenshot at 768 (dashboard), 1024 (appointments), 1440 and 1920 (landing).
- Keyboard: from the Add to waitlist dialog, the clock picker works with keys only (open, arrows across the enabled numbers, Enter, tab to OK). The value is committed and focus returns to the trigger. A bug was found and fixed here: focus was lost after choosing the hour.
- Escape on a dropdown inside a dialog closes only the dropdown. Cancel on the clock leaves the dialog open.
- All ten listed hooks (`appointment-create`, `appointment-cancel`, `waitlist-create`, `recovery-candidates`, `offer-create`, `offer-copy`, `offer-accept`, `offer-decline`, `metric-recovered`, `metric-at-risk`) are present in the source.

### Gaps from the redesign

12. **Live updates not verified against a real hub.** The backend hub was still being built when this was written.
13. **Logo upload, replace and remove not verified end to end**, for the same reason.
14. **Controls are smaller than the 44 px target** in the master prompt: 40 px on phones, 37.5 px from 640 px and 35 px from 1024 px, because the root font size is smaller. This was chosen on purpose for density. The phone bottom bar is 56 px.
15. **Screen readers not tested** with the new pickers. They use Radix roles, labelled buttons and `aria-pressed`, and keyboard use was checked as above.
16. **No customer portal and no cancellation-risk badges in the UI yet.** Both depend on backend work that is not merged.
17. **Service worker still not verified** (same limit as gap 2).

## 14. Working hours, paid status and welcome screen (6 December 2026)
- **Working hours.** Settings has a "Working hours" card: the owner picks opening and closing time (quarter hours, at least one hour, closing may be midnight); staff see it read-only. The booking form validates against the business's own window, the time picker follows it, and the calendar grid follows it and widens to include any appointment booked under older hours. API: `PUT /business/working-hours`, `Business.workStart` / `workEnd`.
- **Paid / not paid.** The appointment drawer shows "Marked paid" / "Not paid" with a toggle (`POST /appointments/{id}/payment`). It records what staff say; the wording never says payment was received or verified. The customer portal shows a read-only "Marked paid by the salon" note. Mock handlers mirror both features.
- **Welcome screen.** `SplashGate` (`src/components/brand/SplashScreen.tsx`) shows an animated mark (rings, wordmark, progress bar) on every new app instance (hard refresh, new tab, reopened app) and again after 10 minutes away or idle. It covers the app while it mounts underneath, respects reduced motion, and is skipped on `/offer/:token` so time-limited offers are reachable immediately.

## 15. Customer status (active / inactive) (6 December 2026)

Contract 1.6.0. The Customers page has a **Status** column (Active / Inactive badge), a **Status** filter (All, Active, Inactive, sent as `?active=`), an
**Active** checkbox in the edit dialog, and a quick **Deactivate / Reactivate** action. A refused deactivation (409, the customer still has upcoming
appointments) shows the server's message as an error toast; nothing changes. **Portal invite** is disabled for an inactive customer (the server also answers 409).
The booking and waitlist customer pickers load only active customers (`useCustomerLookup` sends `active=true`); editing an existing waitlist entry whose customer
became inactive keeps that customer in the picker, marked "(inactive)". The MSW mocks follow the same rules (filter, 409 on upcoming appointments, 400 when booking or
waitlisting an inactive customer, left out of recovery candidates).

Checked in the in-app browser against a local API on a test database: the badge, the refusal toast with the server's message, deactivating a customer with no
upcoming appointments, the disabled invite button. Not checked in a browser: the Status filter, the booking and waitlist pickers, the mock-API mode.

## 16. Roles and user management (6 December 2026)

Contract 1.7.0. Three roles: **owner** (the business admin), **manager** and **staff**. The session carries `user.role`; `useAuth()` exposes `isOwner` and
`canManageCatalog` (owner or manager). The UI mirrors the server's rules but never replaces them, every write is still checked by the API.

| Area | Owner | Manager | Staff |
| --- | --- | --- | --- |
| Customers, appointments, waitlist, recovery, dashboard | yes | yes | yes |
| Services and Staff pages: create and edit | yes | yes | read-only (note shown) |
| Settings (business name, working hours, logo) | yes | read-only | read-only |
| Users page | yes | no | no |

* **Users** (`/app/users`, sidebar "Setup", owner only): table of logins with role and status badges, search, Role and Status filters, paging, a role legend. Actions:
  **New user** (name, email, role, initial password, shared by the owner themselves since nothing is emailed), **Edit** (name, role, active), **Set password**
  (reset someone else's password) and **Deactivate / Reactivate**. The edit dialog sends only the fields that changed. The signed-in owner's own row is marked "You":
  role and status are disabled there and there is no reset action (the server answers 409 for both). A role change or deactivation signs that user out at once.
  Non-owners who open the URL see a "Only the owner can manage users" message and never call the API (`/users` answers 403 for them).
* **Change password** is in every user's account menu (`ChangePasswordDialog`): current and new password, server errors are attached to the right field (wrong current
  password, new equals current).
* `ReadOnlyNote` takes a `who` argument; Services and Staff say "an owner or manager", Settings keeps "the owner".
* MSW mocks implement users (list/filter/create/update/set password), the self-protection and last-owner rules, `change-password`, and manager sign-in
  (`manager*` emails), so the screens work without the API.

Checked in the in-app browser against a local API on a throwaway test tenant: owner list, create with client validation and the server's duplicate-email error,
self row locked, manager sign-in (no Users link, Users URL shows the owner-only message, New service available), change password (wrong current password error on the
field, then success toast), staff sign-in (read-only note on Staff, no Users link). Not checked in a browser: deactivate/reactivate and Set password dialogs, the
Role/Status filters, mobile layout of the Users table, the mock-API mode.
