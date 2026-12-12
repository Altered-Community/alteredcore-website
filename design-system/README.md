# AlteredCore design system

One look for the whole site: the shell (header, menu, footer), the unified Angular 22 SPA
(`frontend/`), and server-rendered PHP pages (`/admin/*` and legacy code pages). The design comes
from Altered Re:Builder; the site has a light and a dark theme and two densities, nothing else to
choose.

- **Source of truth**: this folder; `/design` in Claude Code reads it from the repo (see
  [WORKFLOW.md](WORKFLOW.md)).
- **No build**: plain CSS files, served as they are. The site never runs Node in production. The
  only generated files (icons) are committed.
- **Reference page**: `/pages/design-system` shows every token and component, in both themes and
  both densities.
- **Agent rules**: before modifying anything under `design-system/`, read [AGENTS.md](AGENTS.md).

## Contents

| Path | Role |
|---|---|
| `tokens/tokens.css` | **Every raw value**: colours (light and dark), typography, spacing, radii, shadows, control heights (pointer and touch), layout sizes. The only file with hex colours. |
| `tokens/breakpoints.scss`, `tokens/breakpoints.ts` | The two breakpoints (768, 1200) for media queries and code. CSS cannot read variables in `@media`. |
| `fonts/` | Figtree, self-hosted (OFL). The only site font: the admin has no font setting. |
| `css/base.css` | Document defaults, text styles (`ac-text-*`, `ac-prose`), `ac-sr-only`, SPA root defaults. |
| `css/components/*.css` | The `ac-*` components, one file per family. |
| `css/bridges/bootstrap.css` | Bootstrap 5 components (`.btn`, `.form-control`, `.card`, `.dropdown-menu`…) drawn with the tokens, for `/admin/*` and legacy code pages. |
| `icons/` | Lucide icons and brand logos: `icons.php` (PHP), `sprite.svg` (site JS), `fa-shim.css` (legacy Font Awesome markup), generator `build.mjs`. |
| `php/ui.php` | PHP helpers: `ac_icon()`, stylesheet lists used by the shell. |
| `js/ac.js` | `acIcon()`, listbox, toast and collapsible helpers for server-rendered PHP pages. |
| `docs/tokens.md` | Token groups, theme and density rules, layout and z-index reference. |
| `docs/components/*.md` | One page per component family: markup, variants, states, accessibility, Angular bindings. |
| `WORKFLOW.md` | Designing screens and comparing variants (`/design`, `preview-variants.mjs`, `pr-screenshots.mjs`). |
| `AGENTS.md` | Authoritative rules and update checklist when modifying the design system (`CLAUDE.md` imports it). |

## How it is loaded

| Where | What | How |
|---|---|---|
| Public Angular 22 Full-SPA (`frontend/`) | fonts, tokens, base, components, fa-shim | `spa-entry.php` (`spaShellDocumentStylesheets()`) |
| Admin panel (`/admin/*`) & legacy PHP code pages | same + Bootstrap bridge (admin: light theme only) | `admin/includes/header.php`, `includes/header.php` (`dsDocumentStylesheets()`) |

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
3. **Icons**: Lucide names via `ac_icon('trash-2')` (PHP), `acIcon('trash-2')` (site JS), or `<ac-icon name="trash-2" />` (`frontend/`). Altered game glyphs (`fak fa-collection`, `assets/font/alteredicons.css`) stay as they are.
4. **Accessibility & breakpoints**: native `<button>` / `<a>` / `<input>`, `aria-label` on icon-only buttons, clickable targets ≥ `--ac-hit-min`, WCAG AA in both themes, and only the `768px` / `1200px` breakpoints (`@media (hover: hover)` for `:hover`).

## Using it

### Angular SPA (`frontend/`)

The unified Full-SPA shell (`spa-entry.php`) loads the design-system CSS globally at document level; Angular components set the `ac-*` classes directly. Use the shared UI primitives in `frontend/src/app/ui/` (`AcButton`, `AcIcon`, `AcSegmented`…):

```html
<button acButton variant="secondary" icon="copy" (click)="duplicate()">Dupliquer</button>
<ac-segmented [options]="views" [(value)]="view" />
```

Component SCSS only holds layout or domain styling not covered by `ac-*` classes, using `var(--ac-*)` tokens. Breakpoints in code: `import { BREAKPOINTS } from '…/design-system/tokens/breakpoints'` (or `frontend/src/app/core/breakpoints.ts`, kept in lockstep by `tests/DesignSystemTest.php`).

### Admin PHP pages (`/admin/*` and legacy code pages)

Nothing to load: `admin/includes/header.php` (or `includes/header.php`) includes the stylesheets and `js/ac.js`. Use the `ac-*` classes and `ac_icon()`:

```php
<div class="ac-page">
  <header class="ac-page-header">
    <div>
      <h1 class="ac-page-header__title"><?= h(t('decks.title')) ?></h1>
      <p class="ac-page-header__subtitle"><?= h(t('decks.subtitle')) ?></p>
    </div>
    <div class="ac-page-header__actions">
      <a class="ac-button" href="<?= BASE_URL ?>/admin/?section=…"><?= ac_icon('plus') ?> <?= h(t('common.add')) ?></a>
    </div>
  </header>
</div>
```

Inline scripts on PHP pages that build HTML use `acIcon()`:

```js
button.innerHTML = acIcon('trash-2') + ' ' + label;   // label escaped beforehand
```

## Changing the design system

Follow [AGENTS.md](AGENTS.md) for the mandatory update order (`tokens/tokens.css`, `css/components/`, `docs/components/`, `frontend/src/app/features/design-system/`, `frontend/src/app/ui/`, `icons/build.mjs`, and `php tests/run.php`), and [WORKFLOW.md](WORKFLOW.md) for `/design` artboards and visual variant boards.
