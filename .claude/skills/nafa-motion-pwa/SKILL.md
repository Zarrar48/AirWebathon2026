---
name: nafa-motion-pwa
description: Motion and PWA rules for NafaFlow. Use when adding animation, touching the service worker, manifest, offline page or update prompt.
---

# NafaFlow motion and PWA

## Motion
- `MotionConfig reducedMotion="user"` wraps the app; CSS keyframes (dialogs, drawer, toast, skeleton, check mark) are switched off by the `prefers-reduced-motion` block in `index.css`.
- Animate only transform and opacity, 120 to 320 ms with `--nf-ease`. Motion explains a change (nav indicator, success check, offer countdown); it is never decoration.
- Do not animate layout of data tables or anything a screen reader is reading.

## PWA
- `vite-plugin-pwa` in `injectManifest` mode with a custom `src/sw.ts`. Precache hashed assets, icons, favicon and `offline.html` only.
- Navigations are network-first with an `/offline.html` fallback.
- Never cache `/api/*` or `/offer/*` responses: they hold private business data and one-time links.
- `registerType: 'prompt'`: an update banner lets the user reload; nothing reloads silently mid-form. `PwaProvider` in `src/hooks/pwa.tsx` exposes `usePwa()` and `useOnline()`.
- Manifest: name NafaFlow, theme `#412D3A`, background `#FAF8F7`, 192, 512 and maskable icons.
- A service worker cannot be exercised in the in-app browser. Verify install, offline and update in desktop Chrome against `npm run build && npm run preview`.
