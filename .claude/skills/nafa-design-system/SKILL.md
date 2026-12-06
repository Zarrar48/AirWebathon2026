---
name: nafa-design-system
description: NafaFlow design tokens, palette and component rules. Use when choosing colours, spacing, type, radius or shadows, or when a colour or contrast question comes up in frontend/.
---

# NafaFlow design system

Single source of truth: `src/styles/tokens.css`. Tailwind is mapped in `src/styles/index.css` with `--color-*: initial`, so only the names below exist. Never write a hex or `rgb()` in a component.

## Official brand palette
Porcelain `#FAF8F7` (`bg-porcelain`), Pale Pink `#F8E0E6` (`bg-accent`), Deep Plum `#412D3A` (`text-ink`, `bg-action`).

## Derived tokens (all from the three above)
`blush #F9ECEF` subtle surface, `rose #E2CBD1` decorative borders only, `muted #6B5A64` secondary text, `line #E6CED5` hairlines, `line-strong #8B7E86` input borders, `action-hover #31222C`, `surface #FFFFFF`.

## Semantic (functional, not brand)
`success #176747`, `danger #A52F43`, `warning #805015`, each with a `-soft` background.

## Contrast rules
Text needs 4.5:1, UI boundaries 3:1. Verified: plum on porcelain 11.9, muted on pale pink 5.1, line-strong on white 3.9, white on plum 12.6. `rose` and `line` are decoration; do not use them as the only boundary of an interactive control. On plum panels use `text-porcelain` or `text-accent`.

## Type, shape, motion
Display: serif stack for headings (`.display`). Body: Segoe UI / system sans. Radius 8 / 12 / 18. Shadows are plum-tinted (`--nf-shadow-*`). Durations 120 to 320 ms, one easing.

## Changing the palette
Edit `tokens.css`, `public/offline.html`, the `theme_color` and `background_color` in `vite.config.ts`, `index.html` theme-color, and the `P` object in `scripts/generate-icons.mjs`, then `npm run icons` and re-check contrast.
