# AlteredCore 

Unofficial community website for the [Altered TCG](https://www.altered.gg/) card game.

PHP 8.4 back-end + unified Angular 22 Full-SPA (`frontend/`). Runs on standard shared hosting (Apache + PHP 8.4 + MariaDB) once built.

---

## Philosophy

Zero-framework server core in plain PHP and SQL, paired with the Angular 22 public SPA built into `frontend/dist/`. Feature modules under `features/<domain>/` are declared in `includes/features-manifest.json` (`includes/FeaturePolicy.php`), with API routes in `includes/api.php`.

---

## Requirements

- Apache with `mod_rewrite` enabled
- PHP 8.4 (8.2 and 8.3 also run the code)
- MariaDB 10.x

---

## Quick start (Docker)

```bash
git clone https://github.com/Altered-Community/alteredcore-website.git
cd alteredcore-website
cp config.local.php.example config.local.php
docker compose up --build
```

Site available at **http://localhost:8080**. phpMyAdmin at **http://localhost:8081**. The demo admin account is `admin` / `admin` — change it before any public deployment.

To reset the database: `docker compose down -v && docker compose up`

---

## Manual installation (shared hosting)

**1. Configure** — copy the example and fill in your values:

```bash
cp config.local.php.example config.local.php
```

`config.php` is tracked in git — no copy needed. Set at minimum your DB credentials in `config.local.php`.

**2. Build the front-end** — build locally or in CI and upload `frontend/dist/` (Node.js 22+ is not required on the server):

```bash
cd frontend && npm ci && npm run build
```

**3. Initialize the database and runtime files** — creates `uploads/`, seeds `.json` files from `.json.dist` if missing, creates the database if permitted, imports `sql/schema.sql` with `DB_PREFIX`, and baselines or applies migrations (idempotent):

```bash
php sql/bootstrap.php
```

*(Without SSH/CLI access, substitute `{prefix}` in `sql/schema.sql` and import it manually: `sed 's/{prefix}//g' sql/schema.sql | mariadb -u alteredcore -p alteredcore`.)*

**4. Log in** — the schema seeds a default admin account: `admin` / `admin`. Change the password immediately from the admin panel.

**5. Apache** — `mod_rewrite` must be enabled and `AllowOverride All` set. If the site runs in a subdirectory, set `BASE_URL` in `config.local.php`:

```php
define('BASE_URL', '/alteredcore'); // leave empty if at domain root
```

---

## Authentication

**Local auth (default)** — email + password, no external dependency. Leave `KC_URL` empty.

**Keycloak** — SSO via a Keycloak server. Fill in `KC_URL`, `KC_REALM`, `KC_CLIENT_ID`, `KC_CLIENT_SECRET`, and `ENCRYPTION_KEY`.

---

## Optional features

| Feature | Config key |
|---|---|
| Card collection tracking | `COLLECTION_MODE` |
| Community feedback form | `GITHUB_APP_*` — requires a GitHub App |

---

## Design system

One look for the shell, `/admin/*` (PHP), and the unified Angular 22 SPA (`frontend/`): `design-system/` holds the
tokens (light and dark themes, pointer and touch densities), the `ac-*` components, Lucide icons,
the Bootstrap bridge and the docs. Plain CSS, no build. Reference page: `/pages/design-system`.
Start with [design-system/README.md](design-system/README.md); designing with Claude Code
(`/design`): [design-system/WORKFLOW.md](design-system/WORKFLOW.md).

---

## Features & Unified Angular 22 SPA

Built-in domain features live under `features/<domain>/` and are declared in `includes/features-manifest.json` and `includes/FeaturePolicy.php` (with API routes in `includes/api.php`).

The public front-end is a unified **Angular 22 Full-SPA** under `frontend/` backed by the PHP 8.4 JSON BFF (`/api/v1/site/*`, `/api/{domain}/*`, `/api/v1/services/*`) and bootstrapped via `spa-entry.php` + `includes/spa-shell.php`. Its production bundle (`frontend/dist/`) is built by CI and the deploy workflow (never committed) — zero Node.js is needed in production. The `/admin/*` back-office stays in PHP.

### Full stack (Keycloak, decks API, Angular SPA)

```bash
(cd frontend && npm ci && npm run build)
docker compose -f docker-compose.yml -f docker-compose.stack.yml up -d --build --wait
```

Site on http://localhost:8080 (`WEB_PORT` to change it), Keycloak users `alice` / `bob` (password `TestPassword1234`), decks API on http://localhost:8001. Playwright: `cd tests/e2e && npm ci && npx playwright test`. CI runs the same on every pull request (`.github/workflows/plugins-ci.yml`). Loading checks (skeletons, layout shifts): `npm run loading` and `npm run loading:timeline -- <screen>` in `tests/e2e` (`AGENTS.md` § Checks).

**Alt arts with the real ownership service.** The stack's digital ownership is a mock (`docker/stack/ownership-mock`). To try the default alt arts with [AlteredOwnership](https://github.com/Altered-Re-Union/AlteredOwnership) itself, built from GitHub (alice and bob own Axiom alt arts and have default alt arts; alice is in « Global » mode, with a deck of plain prints that takes her default alt arts):

```bash
docker compose -f docker-compose.yml -f docker-compose.stack.yml -f docker-compose.ownership.yml up -d --build --wait
```

Sign in again after its first start (the service needs the `read-collection` scope in the site's tokens). Details in `docker-compose.ownership.yml` and `docker/stack/ownership-real/`.

**Like production.** To mirror https://altered.re public content (news, content pages, side menu, footer, fonts, logo, home page text, images):

```bash
AC_STACK_MIRROR=1 \
  docker compose -f docker-compose.yml -f docker-compose.stack.yml up -d --build --wait
```

The copy runs once (`docker/stack/mirror-prod.php`); copy again with `docker compose -f docker-compose.yml -f docker-compose.stack.yml exec web php docker/stack/mirror-prod.php --force`, or from preprod with `--source=https://website-preprod.altered.re`. It reads the public pages only: users, feature data and feature settings stay local.

---

## Contributing

See **[CONTRIBUTING.md](CONTRIBUTING.md)** for the branch model, code conventions, and deployment.

PRs are welcome — target the `preprod` branch, not `main`.

---

## License

Licensed under **GPL-3.0** with an attribution requirement — see [LICENSE.md](LICENSE.md).  
Forks and modifications are welcome; derivative works must credit **PolluxTroy** visibly.
