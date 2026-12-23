# Contributing to AlteredCore

## Quick start

Check out the **`preprod`** branch and start the local Docker stack — see [README.md](README.md#quick-start-docker) (or [README.md § Full stack](README.md#full-stack-keycloak-decks-api-angular-spa) for Keycloak, mock services, and the Angular 22 SPA).

---

## Branch model

| Branch | Role |
|---|---|
| `main` | Production. Deployed to the live site on every push. Never committed to directly — only promoted from `preprod` by a maintainer. |
| `preprod` | Integration branch, deployed to the preprod site on every push. All PRs from contributors target this branch. |

```
your fork / feature branch  →  PR  →  preprod  →  main
         (contributor)              (review)       (maintainer)
```

---

## Contributing a feature module

Domain features live under `features/<domain>/` (backend/admin) and `frontend/src/app/features/<domain>/` (Angular 22 Full-SPA), declared in `includes/features-manifest.json` (`includes/FeaturePolicy.php`) with API routes in `includes/api.php`.

### Workflow

1. **Fork** the repository on GitHub.
2. **Clone your fork** and check out `preprod`:
   ```bash
   git clone https://github.com/YOUR_USERNAME/alteredcore-website.git
   cd alteredcore-website
   git checkout preprod
   ```
3. **Create a branch**:
   ```bash
   git checkout -b feature/my-feature
   ```
4. **Add or edit your module** under `features/<domain>/` and `frontend/src/app/features/<domain>/`, declare its pages, admin sections, and metadata in `includes/features-manifest.json` (`FeaturePolicy`), and register API routes in `includes/api.php` (`featureApiRoutes()`).
5. **Test locally** against the Docker stack:
   ```bash
   php tests/run.php
   (cd frontend && npm run lint && npm test && npm run build)
   ```
6. **Commit and push your changes:**
   ```bash
   git add features/my-feature/ frontend/src/app/features/my-feature/ includes/features-manifest.json includes/api.php
   git commit -m "my-feature: short description"
   git push origin feature/my-feature
   ```
7. **Open a Pull Request** targeting **`preprod`**.

---

## Contributing a core change (external developer)

For bug fixes or improvements to the core site (not a feature module):

1. Fork the repository, check out `preprod`, create a branch:
   ```bash
   git checkout -b fix/my-fix
   ```
2. Make your changes, run the checks, commit, and push to your fork.
3. Open a Pull Request targeting **`preprod`**.

---

## Promoting preprod → main (maintainer only)

> **Never use a GitHub Pull Request to promote `preprod` → `main`.** GitHub will immediately suggest a reverse PR to merge `main` back into `preprod`, creating noise and potential merge pollution. Always use the command below.

When `preprod` is tested and stable:

```bash
git push origin preprod:main
```

Pushing to `main` automatically triggers the production deployment workflow.

---

## Code conventions

- **PHP 8.4.** Production and preprod run PHP 8.4.27 (Docker image `php:8.4.27-apache`). PHP 8 syntax is fine; keep new code free of PHP 8.5-only features.
- **Plain PHP, no Composer.** Backend PHP uses zero Composer dependencies; the public front-end is the unified Angular 22 Full-SPA (`frontend/`), built in CI (`npm ci && npm run build`) into `frontend/dist/`.
- **Comments in English.**
- **Interface: the design system.** Every screen uses `design-system/` (`--ac-*` tokens, `ac-*` classes, Angular `frontend/src/app/ui/` primitives, Lucide icons) — read [design-system/README.md](design-system/README.md) before writing UI code. `php tests/run.php` enforces token and component rules.
- **Keep domain code in `features/` and `frontend/src/app/features/`.** Only put genuinely site-wide infrastructure (auth, routing, BFF site endpoints, admin) in core (`includes/`, `admin/`, `api/v1/site/`). Domain API endpoints and feature business logic belong in `features/<domain>/`, with their UI in `frontend/src/app/features/<domain>/`.
- **Keep it simple.** The PHP backend runs on standard PHP hosting (or shared hosting) with MariaDB/MySQL — no root access needed.
- **Card renderer (`shared/card-renderer/`).** After a change, run `npm run typecheck && npm test && npm run build` there and commit the rebuilt `dist/` and `assets/js/card-renderer/`. If you change how gold zones are guessed (`src/rare-diff.ts`), first run `node scripts/generate-official-gold.mjs <CardsData repository> <CardApi URL>`, which updates `src/official-gold.ts`.

---

## License

This project is licensed under **GPL-3.0** with an attribution requirement. If you distribute or deploy a modified version, you must keep a visible credit to **PolluxTroy** in the interface — see [LICENSE.md](LICENSE.md).

The deck builder is under the **MIT** license, and contributions to it are made under that license: see [LICENSE-DECK-BUILDER.md](LICENSE-DECK-BUILDER.md).

---

## Deployment

Deployments to **preprod** (on push to `preprod`) and **production** (on push to `main`) are fully automated by [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) (also runnable manually via `workflow_dispatch`):

1. **Build**: compiles the unified Angular 22 SPA on Node 22 (`cd frontend && npm ci && npm run build`) into `frontend/dist/`.
2. **Backup (SSH)**: before anything changes, copies the deployed files and the `{DB_PREFIX}*` tables to `.deploy-backups/` on the server (denied to the web, last 5 kept). The job stops if this fails.
3. **Allowlist sync (`lftp`)**: transfers only allowlisted directories, root files, and `frontend/dist/` over FTPS/SFTP — plaintext `ftp` is rejected, and `DEPLOY_VERIFY_CERT` (`VERIFY_CERT`) must remain `'yes'` (hash-gated per directory; server-only files such as `config.local.php`, `uploads/`, and admin-edited feature `.json` files — shipped as `.json.dist` — are preserved).
4. **Maintenance**: that transfer starts with `.deploy-maintenance`, which makes `config.php` answer `503` until step 5 is done. If the job fails after that point the site **stays** in maintenance: run the job again, or roll back.
5. **Bootstrap & DB migrations (SSH)**: runs `php sql/bootstrap.php` on the server to seed missing `.json` files from `.json.dist`, initialize a fresh schema, or apply pending SQL migrations. On a brand-new empty DB (`COUNT(is_admin = 1) = 0`), `sql/bootstrap.php` provisions an initial `admin` Super Admin from `AC_INIT_ADMIN_PASSWORD` (env var or `config.local.php` constant); without it no account is created, since a generated password would end up in the public job logs.

### Rolling back

Reverting the commit and letting the job run again is enough when no migration was applied. Otherwise, over SSH in the site directory:

```bash
ls .deploy-backups/                                  # pick the <stamp> of the failed deployment
tar xzf .deploy-backups/<stamp>-files.tar.gz         # previous files
gunzip -c .deploy-backups/<stamp>-db.sql.gz | mysql -u <DB_USER> -p <DB_NAME>
rm -f .deploy-maintenance                            # reopen the site
```

Restoring the database discards what visitors saved since the backup. Files that only exist in the newer version stay on disk; the next deployment removes them.

### Required environment secrets & host verification

Configure these per GitHub environment (`preprod` and `prod`). Both SFTP and SSH host verification **fail closed**: deployment aborts before sending `DEPLOY_PASSWORD` when a required verification value is missing or when `DEPLOY_VERIFY_CERT` is not `'yes'`.

| Name | Type | Required | Purpose |
|---|---|---|---|
| `DEPLOY_PROTOCOL` | Variable or Secret | Yes | Transfer protocol: `sftp` or `ftps` (plaintext `ftp` is rejected). |
| `DEPLOY_HOST` | Variable or Secret | Yes | Target server hostname (reused by `lftp` and SSH). |
| `DEPLOY_USER` | Variable or Secret | Yes | Target server username (reused by `lftp` and SSH). |
| `DEPLOY_PASSWORD` | Secret | Yes | Target server password (reused by `lftp` and SSH). |
| `DEPLOY_SSH_KNOWN_HOSTS` / `SSH_KNOWN_HOSTS` | Variable or Secret (`DEPLOY_SSH_KNOWN_HOSTS`), or Secret (`SSH_KNOWN_HOSTS`) | When `DEPLOY_PROTOCOL=sftp` | OpenSSH `known_hosts` line(s) appended to `~/.ssh/known_hosts` with `sftp:auto-confirm no`. Resolved in order: `vars.DEPLOY_SSH_KNOWN_HOSTS`, `secrets.DEPLOY_SSH_KNOWN_HOSTS`, `secrets.SSH_KNOWN_HOSTS`. |
| `SSH_HOST_FINGERPRINT` | Secret | Yes | SHA-256 host key fingerprint (`SHA256:<base64>`) verified by `appleboy/ssh-action` (`fingerprint`) before running `sql/bootstrap.php`. |
| `DEPLOY_VERIFY_CERT` | Variable | Optional (default `'yes'`) | Mapped to `VERIFY_CERT` for `lftp`; must remain `'yes'` (any other value fails the job — TLS certificate verification cannot be disabled). |

Optional environment variables: `DEPLOY_PORT` (default `22` for SFTP / `21` for FTPS), `DEPLOY_SSH_PORT` (default `22`), `DEPLOY_SERVER_DIR` (default `.` for `lftp` / `$HOME` for SSH), `DEPLOY_PARALLEL` (default `8`), `DEPLOY_SKIP_DB_BACKUP` (`yes` on a host without `mysqldump`, when the database is backed up another way), and `PHP_BIN` (default `php`).

Obtain the host verification values and cross-check them against your hosting provider before saving them:

```bash
# SFTP known_hosts entry (DEPLOY_SSH_KNOWN_HOSTS / SSH_KNOWN_HOSTS)
ssh-keyscan -p <port> <host>

# SSH SHA-256 fingerprint (SSH_HOST_FINGERPRINT) — copy the SHA256:<base64> column
# for the negotiated host key type (e.g. ED25519)
ssh-keyscan -p <ssh-port> <host> | ssh-keygen -E sha256 -lf -
```
