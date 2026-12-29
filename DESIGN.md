# Chroniq Design System (`DESIGN.md`)

> Single source of truth for Chroniq's visual tokens, typography, spatial layout, motion, iconography, and accessibility rules. Implemented in [styles.css](apps/web/src/styles.css). Zero inline `style=` attributes are permitted under CSP `style-src 'self'`.

## 1. Visual Identity
- **Theme identity**: Precision Neutral Workstation — calm Zinc / Porcelain neutral planes paired with a single Sapphire interactive accent and Emerald solely for verified privacy state.
- **No decorative clutter**: No neon gradients, background grid noise, floating orbs, or unrelated per-category rainbow badges.
- **Dual themes**: Light (`Studio Alabaster`, `#fafafa`) and Dark (`Obsidian Zinc`, `#09090b`) sharing identical structural hierarchy and logo proportions.

## 2. Token Architecture (3 Layers)

Tokens are implemented as CSS custom properties in [styles.css](apps/web/src/styles.css):

| Role | Light Token | Dark Token | Usage |
| :--- | :--- | :--- | :--- |
| Canvas (`--cq-bg`) | `#fafafa` | `#09090b` | Root viewport and footer rail |
| Nav Chrome (`--cq-nav`) | `rgba(250,250,250,0.88)` | `rgba(9,9,11,0.86)` | Sticky frosted top navigation |
| Surface (`--cq-surface`) | `#ffffff` | `#111114` | Primary cards, panels, drawers |
| Elevated (`--cq-surface-2`) | `#f4f4f5` | `#16161a` | Nested panels and dashed placeholders |
| Muted Well (`--cq-muted`) | `#f4f4f5` | `#18181c` | Inputs, chips, icon wells, `<kbd>` |
| Border (`--cq-line`) | `#e4e4e7` | `rgba(255,255,255,0.085)` | Hairline structural dividers |
| Strong Border (`--cq-line-strong`) | `#d4d4d8` | `rgba(255,255,255,0.16)` | Hover borders and search bar |
| Primary Ink (`--cq-ink`) | `#09090b` | `#f4f4f5` | Headings and primary copy |
| Secondary Ink (`--cq-ink-soft`) | `#52525b` | `#a1a1aa` | Descriptions and muted navigation |
| Dim Ink (`--cq-ink-dim`) | `#71717a` *(verify ≥4.5:1 on muted wells)* | `#8a8a93` | Labels, metadata, counts |
| Primary CTA (`--cq-cta-bg` / `--cq-cta-fg`) | `#09090b` / `#fafafa` | `#f4f4f5` / `#09090b` | High-contrast action buttons |
| Accent (`--cq-accent`) | `#2563eb` | `#3b82f6` | Focus rings, progress bars, subtle radial wash |
| Success (`--cq-ok-*`) | `#065f46` on `#ecfdf5` | `#6ee7b7` on `rgba(16,185,129,0.12)` | Verified privacy / zero-upload state only |
| Warning (`--cq-warn-*`) | `#92400e` on `#fffbeb` | `#fcd34d` on `rgba(245,158,11,0.12)` | Private Mode banner, ITP / opt-in notices |
| Danger (`--cq-danger-*`) | `#991b1b` on `#fef2f2` | `#fda4af` on `rgba(244,63,94,0.12)` | Validation errors and destructive states |

## 3. Typography
All fonts are **self-hosted** variable fonts (zero Google Fonts CDN calls):
- **Display**: `Space Grotesk Variable` (`--cq-font-display`, tracking `-0.03em`) — headings (`h1`–`h4`) and brand wordmark.
- **Body / UI**: `Noto Sans Variable` (`--cq-font-body`) — prose, buttons, forms, navigation.
- **Monospace**: `JetBrains Mono Variable` (`--cq-font-mono`, `.cq-tabular` for `tabular-nums`) — byte deltas, hashes, recipes, QR readouts, code editors.
- **Sizing**: Responsive hero scale (`text-4xl` → `54px`), comfortable reading width (`max-w-xl` / `max-w-2xl` in hero), zoom-safe up to 200%.

## 4. Layout & Spatial Rules
- Primary max container width: `max-w-6xl` centered (`px-4 sm:px-6`).
- Sticky single-line desktop header (`h-14`), wrapping secondary strip strictly below `md`.
- Visual reading order matches DOM order; no `grid-auto-flow: dense`.
- Use `.cq-*` classes (`.wb-*` aliases remain only for backward-compatible drawer modules).
- RTL scaffold (`dir="ltr"` root) prepared for future locale packs.

## 5. Iconography & Brand Mark
- **Brand logo** ([ChroniqLogo.tsx](apps/web/src/components/ChroniqLogo.tsx), [icon.svg](apps/web/public/icon.svg)): rounded-square tile inverting automatically with theme (`--cq-logo-bg`), open geometric C-ring, sapphire rotated diamond core, single accent dot.
- **UI icons**: `lucide-react` monochrome (`currentColor`), consistent stroke weight, inside uniform `.cq-icon-well` containers (`FamilyIcon.tsx`). Never mix icon families.

## 6. Motion & Reduced Motion
- Restraint over spectacle: border/shadow/opacity transitions at `120ms`–`140ms ease`.
- **Forbidden**: `background-color` transition flashes during theme toggles.
- Must honor `@media (prefers-reduced-motion: reduce)` by disabling transitions and animations.

## 7. Accessibility Standards (WCAG 2.2 AA)
- Skip link (`.cq-skip`) jumping directly to `#main-content`.
- Visible `2px` `--cq-accent` `:focus-visible` outline (`outline-offset: 2px`) on all interactive controls.
- Dialog drawers expose `role="dialog"`, `aria-modal="true"`, and descriptive `aria-label`.
- Normal text contrast target `≥ 4.5:1` (`≥ 3:1` for large text and UI controls) in **both** light and dark themes.
- QR codes render as a single merged `<path>` (`#000000` on `#ffffff`) with a full **4-module ISO/IEC 18004 quiet zone** and `shapeRendering="crispEdges"`.
