# AlteredCore website

Unified **Rust 1.100** (Axum 0.8 + Tokio + SQLx MySQL 8.0) backend and **Angular 22 Full-SPA** front-end (`CLAUDE.md` imports this file; zero PHP, zero Apache):

- **Rust Backend (`backend/`)**:
  - `backend/server/` (`alteredcore-server`): unified HTTP server & CLI (`serve`, `bootstrap`, `migrate`, `seed`, `seed-decks`, `mirror-prod`). Serves the Angular 22 SPA shell (`/` + `/pages/*` + `/admin/*` with `#ac-bootstrap`, `frontend/dist/app-manifest.json`, server-side SEO/OG), Site BFF (`/api/v1/site/*`), Admin REST API (`/api/v1/admin/*`), Feature APIs (`/api/{domain}/*` + `/papi/*`), Service Proxy (`/api/v1/services/{service}/*`), Auth (`/auth/*`), and PWA/RSS/static assets. Card search is a separate service, [`SearchApi`](https://github.com/Altered-Re-Union/SearchApi) (`UNIQUES_API_URL`): the SPA calls it directly, the server through `backend/server/src/search.rs`.
  - `backend/crates/`: reusable domain crates (`content-html`, `deck-image`, `deckfmt`, `events-sync`, `integrations`, `safe-http`, `sql-macros`, `stack-tools`).
  - **SQL**: write every query as `db.q(sql!("… {table} …"))`. `sql!` (`backend/crates/sql-macros`) checks it against the schema at compile time, through `sqlx::query!` and the committed `backend/.sqlx`; varying parts are literals (`filter = if … { "…" } else { "" }`) or `ids = placeholders(n)`. After changing a query or `sql/`, run `backend/sqlx-prepare.sh` (needs an empty MySQL 8.0) and commit `backend/.sqlx`.
  - Follow Rust 2018+ module layout (`foo.rs` + `foo/`, never create `mod.rs`).
- **Unified Angular 22 SPA (`frontend/`)**: standalone/signals SPA serving **both** public pages and `/admin/*` (including native Card Referential / Card Forge) with document-level design-system CSS, zero Shadow DOM, and zero Bootstrap.
- **Deck builder (`features/{deck,decks,editor,search,shared}`, `ui/`)**: also shown by TumultEngine's app, so it reads nothing of the site directly: services, rights, session and title come from `frontend/src/app/core/host/`, the language from `core/i18n/locale-state`. `npm run lint` checks its imports (`scripts/check-deck-builder.mjs`). `frontend/src/deckbuilder/` makes it a package for that app (shadow root, its own scrolling element: use `core/host/scroller`, not `window`); a tag `deckbuilder-vX.Y.Z` releases it (its `README.md`).
- **Domain vocabulary**: when naming models, endpoints, or concepts, consult `GLOSSARY.md`.
- **Feature Modules**: when adding or gating features, pages, services, or nav links, read `includes/features-manifest.json` and `backend/server/src/policy/features.rs`.
- **Setup, stack & workflow**: see `README.md`, `CONTRIBUTING.md`, and `.env.example`.

## Interface: always the design system

- **UI markup, CSS, or components**: read `design-system/README.md` before editing; **design-system internals**: also read `design-system/AGENTS.md`; **design → code (`/design`, variants)**: read `design-system/WORKFLOW.md`.
- **Tokens only**: source all colours, radii, shadows, spacing, font sizes, and control heights from `var(--ac-*)` (`design-system/tokens/tokens.css`, the sole file with raw values or `[data-theme]` / `[data-density]` selectors) — no hex colours or pixel control heights.
- **Components**: compose with `ac-*` classes (`design-system/css/components/`) and Angular UI primitives (`frontend/src/app/ui/`). Zero Bootstrap across public and `/admin/*`.
- **Icons**: render Lucide icons via `<ac-icon>` in `frontend/` or `acIcon('name')` in standalone scripts (`design-system/icons/fa-shim.css` covers legacy `fa-*` markup in DB content only). Regenerate icons with `node design-system/icons/build.mjs`.

## Checks

- **Rust crates & unified server (`backend/crates/*`, `backend/server/`)**: `cargo test --workspace --locked` and `cargo clippy --workspace --all-targets --locked -- -D warnings`.
- **Shared card renderer (`shared/card-renderer/`)**: `npm ci && npm run typecheck && npm test && npm run build`.
- **Angular SPA (`frontend/`)**: `npm run lint && npm test && npm run build`.
- **Deck builder's package**: `npm run deck-builder:package` in `frontend/`, then `npm run deck-builder` in `tests/e2e/` (no stack needed).
- **Feature Node tests**: `node --test features/*/tests/*.test.mjs`.
- **E2E (Playwright)**: `tests/e2e`, `frontend/e2e`, and `features/*/e2e` against the full stack (`README.md` § Full stack).
- **Loading & CLS (`tests/e2e`)** — run whenever changing a screen's initial render, skeleton, placeholder, async media, or responsive layout:
  - `npm run loading` (desktop/mobile, first/second visit; CLS budgets in `frontend/e2e/rebuilder/loading-budgets.json` — lower on fix, never raise to pass; register routes/states in `frontend/e2e/rebuilder/screens.ts`).
  - `npm run loading:timeline -- <screen>` for frame-by-frame PR evidence (`--compare` vs base; options in `tests/e2e/loading-timeline.ts`).
  - `npm run loading:matrix` across all 9 `VIEWPORTS` (`tests/e2e/loading.ts`) after width-dependent or breakpoint changes.
