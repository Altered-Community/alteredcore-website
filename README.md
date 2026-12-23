# AlteredCore

Unofficial community website for the [Altered TCG](https://www.altered.gg/) card game.

Unified **Rust 1.100** (Axum 0.8 + Tokio + SQLx MySQL 8.0) back-end and **Angular 22 Full-SPA** (`frontend/`, covering both public pages and `/admin/*`). Distributed as an immutable multi-stage OCI container (`ghcr.io/altered-community/alteredcore-website`) — zero PHP, zero Apache.

---

## Architecture

- **`backend/server` (`alteredcore-server`)**: single Rust binary serving:
  - Angular 22 SPA shell (`/` + `/pages/*` + `/admin/*`) with server-side SEO/OG metadata and `#ac-bootstrap` initial state
  - Site BFF (`/api/v1/site/*`), Admin REST API (`/api/v1/admin/*`), Feature APIs (`/api/{domain}/*`), Service Proxy (`/api/v1/services/{service}/*`), Auth (`/auth/*`), PWA (`/sw.js`, `/manifest.webmanifest`), RSS (`/pages/rss`), and static assets
  - Built-in CLI subcommands: `serve`, `bootstrap`, `migrate`, `seed`, `seed-decks`, `mirror-prod`
- **`backend/crates/*`**: domain libraries (`content-html`, `deck-image`, `deckfmt`, `events-sync`, `integrations`, `safe-http`, `sql-macros`, `stack-tools`).
- **`frontend/`**: unified Angular 22 standalone/signals SPA (public site + `/admin/*` back-office + Card Referential / Card Forge), compiled into `frontend/dist/`.
- **`shared/card-renderer/`**: shared zero-Angular card renderer library and `<altered-card>` Web Component.
- **[`SearchApi`](https://github.com/Altered-Re-Union/SearchApi)**: card search, a separate service set by `UNIQUES_API_URL` (default: production, `https://search.altered.re`). The SPA calls it directly; the server uses it for owned Uniques, favorites and deck images (`backend/server/src/search.rs`). The site stays up without it.
- **`includes/features-manifest.json`**: declarative registry of feature modules, routes, and admin sections enforced by `backend/server/src/policy/features.rs`.

---

## Requirements

- **Docker** (with Buildx) for containerized runs, **or** for native local development:
  - **Rust 1.100+** (edition 2024)
  - **Node.js 22.22+** (build-time only for `shared/card-renderer` and `frontend/` — never required in production)
  - **MySQL 8.0** (or MariaDB 10.11+)

---

## Quick start (Docker)

```bash
git clone https://github.com/Altered-Community/alteredcore-website.git
cd alteredcore-website
docker compose up -d --build --wait
```

Site available at **http://localhost:8080** (`WEB_PORT` to override). Optional phpMyAdmin at **http://localhost:8081** via `docker compose --profile tools up -d`. Ports bind to `127.0.0.1` by default (override `BIND_ADDR` to expose). The demo admin account (`admin` / `admin`) comes from `AC_INIT_ADMIN_PASSWORD` in the local dev Compose files only — override or unset it before any public deployment.

Persistent volumes declared in `docker-compose.yml` (mount these in production OCI deployments so runtime state survives container restarts):
- `/data/uploads` — user & admin media uploads
- `/app/data` — deck-image cache and runtime data
- `/app/features/cards/data`, `/app/features/events/data`, `/app/features/tournaments/data` — feature-specific runtime caches & metadata

To reset the database: `docker compose down -v && docker compose up -d --wait`

---

## Configuration & Native Run

All runtime settings are driven by environment variables (see **[.env.example](.env.example)** and `backend/server/src/config.rs`):

```bash
cp .env.example .env
# Edit .env (DB_*, KC_*, ENCRYPTION_KEY, upstream URLs, etc.)

# 1. Build front-end assets
(cd shared/card-renderer && npm ci && npm run build)
(cd frontend && npm ci && npm run build)

# 2. Build the unified Rust server
(cd backend && cargo build --release -p alteredcore-server)

# 3. Bootstrap DB schema, migrations, and initial Super Admin (idempotent)
AC_INIT_ADMIN_PASSWORD='your-strong-password' ./backend/target/release/alteredcore-server bootstrap

# 4. Run the server (also applies idempotent pending SQL migrations on startup)
./backend/target/release/alteredcore-server
```

If `AC_INIT_ADMIN_PASSWORD` is omitted during `bootstrap` on an empty DB (`COUNT(is_admin = 1) = 0`), a random URL-safe password is generated and printed once to `STDERR`.

---

## Authentication

- **Local auth (default)** — email + password, no external dependency. Leave `KC_URL` empty.
- **Keycloak** — OIDC SSO via Keycloak. Set `KC_URL`, `KC_REALM`, `KC_CLIENT_ID`, `KC_CLIENT_SECRET`, and a 64-char hex `ENCRYPTION_KEY`.

---

## Security defaults

See `.env.example` for full documentation of every environment variable.

| Setting | Default | Notes |
|---|---|---|
| `SITE_URL` | unset | Recommended in production (e.g. `https://altered.re`). Canonical origin for RSS links (`/pages/rss`) and deck preview QR codes (`/api/cards/deck-image`); avoids `Host`-derived URLs. |
| `TRUSTED_PROXIES` | unset | Comma-separated proxy CIDRs/IPs permitted to supply `X-Forwarded-*` headers behind Traefik/Nginx. |
| `TRUSTED_HOSTS` | unset | Optional comma-separated `Host` header allowlist. |
| `TOURNAMENTS_API_URL` / `TOURNAMENTS_API_KEY` | unset | Pins the Tournament Reports GameApi server-side base URL & adjustment key via environment variable rather than the admin DB setting. |
| `GITHUB_APP_PRIVATE_KEY` | unset | Accepts single-line base64-encoded PEM (recommended for `.env`), raw PEM, or `\n`-escaped PEM. |
| CMS pages & sanitization | strict | `type='code'` pages and raw `<script>` execution are permanently disabled; all CMS HTML is sanitized via `content-html` (`ammonia`). |

---

## Design system

One look across the entire application (public pages and `/admin/*`): `design-system/` holds the tokens (light and dark themes, pointer and touch densities), the `ac-*` component CSS, Lucide icons (`design-system/icons/build.mjs`), and docs. Plain CSS, zero Bootstrap, zero Shadow DOM. Reference page: `/pages/design-system`.
Start with [design-system/README.md](design-system/README.md); designing with Claude Code (`/design`): [design-system/WORKFLOW.md](design-system/WORKFLOW.md).

---

## Full stack (Keycloak, DeckApi, Angular SPA, Playwright E2E)

```bash
docker compose -f docker-compose.yml -f docker-compose.stack.yml up -d --build --wait
```

Site on http://localhost:8080 (`WEB_PORT` to override), Keycloak users `alice` / `bob` (password `TestPassword1234`), DeckApi on http://localhost:8001, and a zero-dependency Node 22 digital ownership mock (`docker/stack/ownership-mock/index.mjs`).

Playwright E2E:

```bash
cd tests/e2e && npm ci && npx playwright test
```

Loading & CLS checks: `npm run loading` and `npm run loading:timeline -- <screen>` in `tests/e2e` (`AGENTS.md` § Checks).

**Alt arts with the real ownership service.** To test default alt arts against [AlteredOwnership](https://github.com/Altered-Re-Union/AlteredOwnership):

```bash
docker compose -f docker-compose.yml -f docker-compose.stack.yml -f docker-compose.ownership.yml up -d --build --wait
```

Sign in again after first start (`keycloak-scopes.sh` adds the `read-collection` scope). Details in `docker-compose.ownership.yml` and `docker/stack/ownership-real/`.

**Mirror production content.** To mirror https://altered.re public content (news, content pages, nav, footer, logo, images) once:

```bash
AC_STACK_MIRROR=1 \
  docker compose -f docker-compose.yml -f docker-compose.stack.yml up -d --build --wait
```

Re-run at any time with `docker compose -f docker-compose.yml -f docker-compose.stack.yml exec web /app/alteredcore-server mirror-prod --force`.

---

## Contributing

See **[CONTRIBUTING.md](CONTRIBUTING.md)** for the branch model, code conventions, and OCI deployment workflow.

PRs are welcome — target the `preprod` branch, not `main`.

---

## License

Licensed under **GPL-3.0** with an attribution requirement — see [LICENSE.md](LICENSE.md).  
Forks and modifications are welcome; derivative works must credit **PolluxTroy** visibly.
