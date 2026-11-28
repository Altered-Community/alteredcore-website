# AlteredCore website

Instructions for coding agents (Codex, Cursor, Copilot, Claude Code…). Claude Code reads them
through `CLAUDE.md`, which imports this file.

PHP 8.4 JSON BFF / admin backend + unified **Angular 22 Full-SPA** public front-end:

- **Public UI (`frontend/`)**: single unified Angular 22 standalone/signals SPA (zero Shadow DOM, zero Bootstrap 5), styled directly at document level with `design-system/` tokens and `ac-*` components. Served from `spa-entry.php` (index `frontend/dist/app-manifest.json`, `#ac-bootstrap` initial payload, server-side SEO/OG metadata) via `.htaccess` rewrites for `/`, `/pages/*`, and feature deep links.
- **PHP Backend / Admin (`api/`, `auth/`, `admin/`, `features/`, `includes/`)**:
  - Public Site BFF (`/api/v1/site/*`, `api/v1/site/_router.php`)
  - Feature APIs (`/api/{domain}/{endpoint}`, `includes/api.php`)
  - Service Proxy (`/api/v1/services/{service}/*`, `api/v1/services/proxy.php`)
  - Admin panel (`/admin/*`, PHP 8.4)

See `README.md` and `CONTRIBUTING.md`.

## Interface: always the design system

Every screen — shell, core pages, features, SPA modules, admin — uses the design system in
`design-system/`. Before writing or changing any HTML, CSS or UI component, read
`design-system/README.md`; before changing the design system itself, also read
`design-system/AGENTS.md`. Design → code workflow: `design-system/WORKFLOW.md`.

The rules that matter most:

- Colours, radii, shadows, spacing, font sizes and control heights come from `var(--ac-*)`
  (`design-system/tokens/tokens.css`). No hex colour and no pixel height in page or feature CSS.
- Use the `ac-*` components (`design-system/css/components/`, documented in
  `design-system/docs/components/`) before writing new CSS. Missing a reusable component? Add it
  to the design system first.
- Light and dark themes, pointer and touch densities: tokens handle them. Never write
  `[data-theme='dark']` rules in page or feature CSS.
- Icons: Lucide, `ac_icon('name')` in PHP, `acIcon('name')` in site JS, the framework's icon
  component in SPA modules. No Font Awesome in new code (`fa-*` classes still render, through
  `design-system/icons/fa-shim.css`, for markup not migrated yet).
- Bootstrap stays for the grid, spacing utilities and pages not migrated yet; new code prefers
  `ac-*` classes.

## Checks

- PHP tests: `php tests/run.php` (in Docker: `docker compose exec web php tests/run.php`; discovers core and `features/*/tests`), plus `node --test features/*/tests/*.test.mjs`.
- Unified Angular 22 SPA (`frontend/`): `npm run lint && npm test && npm run build`; e2e with Playwright in
  `tests/e2e` and `features/*/e2e` against the full stack (`README.md` § Full stack).
- Loading (skeletons, layout shifts): after any change to what a screen shows while it loads (placeholder, skeletons,
  data or images arriving after the first screen, the runtime), in `tests/e2e`:
  - `npm run loading`: every Re:Builder screen on a slow phone network, first and second visit, desktop and mobile
    (`frontend/rebuilder/e2e/loading.spec.ts`, also run by the CI). It fails on an empty frame, the app shown unstyled,
    the skeleton losing the site's font or a « Chargement… » title. A CLS over the screen's budget
    (`frontend/rebuilder/e2e/loading-budgets.json`: 0.01, or today's value for a known shift; lower a budget when a fix
    lands, never raise one to pass) is a warning, not a failure: on the CI, a pull request comment with a screenshot of
    the boxes that moved (job « CLS warnings »).
  - `npm run loading:timeline -- <screen> [--viewport <size> | --desktop] [--first-visit] [--frames] [--compare <other stack>]`:
    the loading frame by frame (empty frames in red, shifts marked) with its report, for the PR's evidence; `--compare`
    puts the base branch's stack (before) and this one (after) in one image. Header of `tests/e2e/loading-timeline.ts`
    for the options.
  - `npm run loading:matrix [-- --screens a,b --viewports a,b --runs n]`: the CLS of every screen at eight sizes (phones,
    tablet, laptops, desktops: `VIEWPORTS` in `tests/e2e/loading.ts`), on both sides of the breakpoints, in one table
    with what moved. Run it after a layout change that depends on the width (a breakpoint, a container query, a skeleton
    whose size is set for one width).
  - A new screen or a new loading state: add it to `frontend/rebuilder/e2e/screens.ts`; the recorder
    (`tests/e2e/loading.ts`) works for any SPA module.
