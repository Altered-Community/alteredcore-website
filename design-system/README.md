# AlteredCore design system

One look for the whole site: the shell (header, menu, footer) and the unified Angular 22 Full-SPA
(`frontend/`, covering both public pages and `/admin/*`). The design comes from Altered Re:Builder;
the site has a light and a dark theme and two densities, nothing else to choose.

- **Source of truth**: this folder; `/design` in Claude Code reads it from the repo (see
  [WORKFLOW.md](WORKFLOW.md)).
- **No build**: plain CSS files, served directly by `alteredcore-server`. The site never runs Node
  in production. The only generated files (icons) are committed.
- **Reference page**: `/pages/design-system` shows every token and component, in both themes and
  both densities.
- **Agent rules**: before modifying anything under `design-system/`, read [AGENTS.md](AGENTS.md).

## Contents

| Path | Role |
|---|---|
| `tokens/tokens.css` | **Every raw value**: colours (light and dark), typography, spacing, radii, shadows, control heights (pointer and touch), layout sizes. The only file with hex colours. |
| `tokens/breakpoints.scss`, `tokens/breakpoints.ts` | The two breakpoints (768, 1200) and the height of a phone in landscape (540), for media queries and code. CSS cannot read variables in `@media`. |
| `fonts/` | Figtree, self-hosted (OFL). The only site font: the admin has no font setting. |
| `css/base.css` | Document defaults, text styles (`ac-text-*`, `ac-prose`), `ac-sr-only`, SPA root defaults. |
| `css/components/*.css` | The `ac-*` components, one file per family. |
| `icons/` | Lucide icons and brand logos: `sprite.svg` (sprite fallback / `acIcon()`), `fa-shim.css` (legacy Font Awesome markup in DB content), `inline-icons.json`, generator `build.mjs` (also emits `frontend/src/app/ui/icon/icon-data.generated.ts`). |
| `js/ac.js` | Optional vanilla JS helpers (`acIcon()`, theme toggle, listbox, toast, collapsible) for static/standalone embeds. |
| `docs/tokens.md` | Token groups, theme and density rules, layout and z-index reference. |
| `docs/components/*.md` | One page per component family: markup, variants, states, accessibility, Angular bindings. |
| `WORKFLOW.md` | Designing screens and comparing variants (`/design`, `preview-variants.mjs`, `pr-screenshots.mjs`). |
| `AGENTS.md` | Authoritative rules and update checklist when modifying the design system (`CLAUDE.md` imports it). |

## How it is loaded

The Rust SPA shell (`backend/server/src/web/spa.rs`, `spa_shell_document_stylesheets()`) loads
`fonts/fonts.css`, `tokens/tokens.css`, `css/base.css`, `css/components/*.css`, and
`icons/fa-shim.css` globally at document level for the unified Angular 22 SPA (`/` + `/pages/*` +
`/admin/*`) with zero Shadow DOM and zero Bootstrap.

The shell sets two attributes on `<html>`:

- `data-theme="dark"` when the dark theme is on (absent in light);
- `data-density="pointer" | "touch"`: `touch` when the pointer is coarse or the window is under
  768 px. Control heights, field font sizes and page gutters follow.

Components never read these attributes: every value that changes with a mode is a token defined on
`:root` in `tokens/tokens.css`.

## Core rules

Full rules and enforcement details live in [AGENTS.md](AGENTS.md) and [docs/tokens.md](docs/tokens.md):

1. **Tokens only (`var(--ac-*)`)** for colours, radii, shadows, spacing, font sizes, and control heights (`--ac-control-sm | md | lg`). Never hard-code hex colours, pixel heights, or `[data-theme]` / `[data-density]` selectors outside `tokens/tokens.css`.
2. **Components first**: reuse `ac-*` classes ([docs/components/README.md](docs/components/README.md)) and Angular primitives (`frontend/src/app/ui/`). Domain-specific pieces stay in their feature folder and consume `--ac-*` tokens.
3. **Icons**: Lucide names via `<ac-icon name="trash-2" />` (`frontend/`) or `acIcon('trash-2')` (standalone JS). Altered game glyphs (`fak fa-collection`, `assets/font/alteredicons.css`) stay as they are.
4. **Accessibility & breakpoints**: native `<button>` / `<a>` / `<input>`, `aria-label` on icon-only buttons, clickable targets ≥ `--ac-hit-min`, WCAG AA in both themes, and only the `768px` / `1200px` breakpoints, with `540px` high for a phone in landscape ([docs/tokens.md](docs/tokens.md)) (`@media (hover: hover)` for `:hover`).

## Using it

### Angular 22 SPA (`frontend/`)

The Rust SPA shell loads the design-system CSS globally at document level; Angular components set
the `ac-*` classes directly. Use the shared UI primitives in `frontend/src/app/ui/` (`AcButton`,
`AcIcon`, `AcSegmented`…):

```html
<button acButton variant="secondary" icon="copy" (click)="duplicate()">Dupliquer</button>
<ac-segmented [options]="views" [(value)]="view" />
```

Component SCSS only holds layout or domain styling not covered by `ac-*` classes, using
`var(--ac-*)` tokens. Breakpoints in code: `import { BREAKPOINTS } from '…/design-system/tokens/breakpoints'`
(or `frontend/src/app/core/breakpoints.ts`).

## Changing the design system

Follow [AGENTS.md](AGENTS.md) for the mandatory update order (`tokens/tokens.css`, `css/components/`,
`docs/components/`, `frontend/src/app/features/design-system/`, `frontend/src/app/ui/`,
`icons/build.mjs`, and frontend/backend test checks), and [WORKFLOW.md](WORKFLOW.md) for `/design`
artboards and visual variant boards.
