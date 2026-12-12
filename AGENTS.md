# AlteredCore website

PHP 8.4 JSON BFF / admin backend + unified **Angular 22 Full-SPA** public front-end (`CLAUDE.md` imports this file):

- **Public UI (`frontend/`)**: unified Angular 22 standalone/signals SPA (document-level CSS, zero Shadow DOM, zero Bootstrap), served via `spa-entry.php` (`#ac-bootstrap` initial payload, `frontend/dist/app-manifest.json`, server-side SEO/OG).
- **PHP Backend / Admin**: Site BFF `/api/v1/site/*` (`api/v1/site/_router.php`), Feature APIs `/api/{domain}/*` (`includes/api.php`), Service Proxy `/api/v1/services/{service}/*` (`api/v1/services/proxy.php`), Admin panel `/admin/*`.
- **Domain vocabulary**: when naming models, endpoints, or concepts, consult `GLOSSARY.md`.
- **Feature Modules**: when adding or gating features, pages, services, or nav links, read `includes/features-manifest.json` and `includes/FeaturePolicy.php`.
- **Setup, stack & workflow**: see `README.md` and `CONTRIBUTING.md`.

## Interface: always the design system

- **UI markup, CSS, or components**: read `design-system/README.md` before editing; **design-system internals**: also read `design-system/AGENTS.md`; **design → code (`/design`, variants)**: read `design-system/WORKFLOW.md`.
- **Tokens only**: source all colours, radii, shadows, spacing, font sizes, and control heights from `var(--ac-*)` (`design-system/tokens/tokens.css`, the sole file with raw values or `[data-theme]` / `[data-density]` selectors) — no hex colours or pixel control heights.
- **Components**: compose with `ac-*` classes (`design-system/css/components/`) and Angular UI primitives (`frontend/src/app/ui/`). Bootstrap 5 stays only for `/admin/*` and legacy `type='code'` pages.
- **Icons**: render Lucide icons via `ac_icon('name')` in PHP, `acIcon('name')` in site JS, and `<ac-icon>` in `frontend/` (`design-system/icons/fa-shim.css` covers unmigrated `fa-*` markup only).

## Checks

- **PHP & Node**: `php tests/run.php` (Docker: `docker compose exec web php tests/run.php`) and `node --test features/*/tests/*.test.mjs`.
- **Angular SPA (`frontend/`)**: `npm run lint && npm test && npm run build`.
- **E2E (Playwright)**: `tests/e2e`, `frontend/e2e`, and `features/*/e2e` against the full stack (`README.md` § Full stack).
- **Loading & CLS (`tests/e2e`)** — run whenever changing a screen's initial render, skeleton, placeholder, async media, or responsive layout:
  - `npm run loading` (desktop/mobile, first/second visit; CLS budgets in `frontend/e2e/rebuilder/loading-budgets.json` — lower on fix, never raise to pass; register routes/states in `frontend/e2e/rebuilder/screens.ts`).
  - `npm run loading:timeline -- <screen>` for frame-by-frame PR evidence (`--compare` vs base; options in `tests/e2e/loading-timeline.ts`).
  - `npm run loading:matrix` across all 8 `VIEWPORTS` (`tests/e2e/loading.ts`) after width-dependent or breakpoint changes.
