---
name: nafa-frontend-premium-ui
description: Build or review a NafaFlow screen so it feels premium, accessible and responsive. Use when adding or restyling any page, form, table, dialog or empty/error state under frontend/.
---

# NafaFlow premium UI

A screen is done only when it holds up at 320, 390, 768, 1024, 1440 and 1920 px with no horizontal page scroll.

## Layout and hierarchy
- One primary action per view, in the page header (`Button` default variant). Secondary actions use `secondary`/`ghost`.
- Mobile first. Below `md` tables become stacked cards (`DataTable` does this); filters use `grid-cols-2`, with search spanning both columns.
- Touch targets are at least 44px. Bottom nav sits above `--nf-safe-bottom`.
- Numbers use `tnum`. Money goes through `formatMoney` (PKR), times through the PKT helpers in `src/utils/format.ts`. Never `toLocaleString` ad hoc.

## Every data view has four states
Loading (skeleton, not spinner), empty (say what to do next), error (`ErrorState` with retry, Problem Details `detail` text), and populated. Mutations show a toast and invalidate through `useInvalidateOperations`.

## Accessibility checklist
- Real `<label>` per field via `FormField`; errors tied with `aria-describedby`; first invalid field gets focus.
- Dialogs and drawers are Radix (focus trap, Esc, return focus). Never hand-roll one.
- Status is never colour alone: pair colour with an icon and text (`StatusBadge`).
- Scrollable regions are `role="region"` with a label and `tabIndex={0}`.
- Focus ring is `--nf-focus`; do not remove outlines.
- Motion respects `prefers-reduced-motion` (see `nafa-motion-pwa`).

## No fake UI
No control without a working handler, no invented metrics, no placeholder charts. If the API lacks something, show it as unavailable and list it in `docs/FRONTEND.md` under gaps. Mock data lives only in `src/mocks` and only runs in dev.

## Before saying done
`npm run typecheck && npm run lint && npm run build`, then check the screen against the checklist above in the browser.
