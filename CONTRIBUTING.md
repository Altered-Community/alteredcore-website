# Contributing to AlteredCore

## Quick start

Check out the **`preprod`** branch and start the local Docker stack — see [README.md](README.md#quick-start-docker) (or [README.md § Full stack](README.md#full-stack-keycloak-deckapi-angular-spa-playwright-e2e) for Keycloak, DeckApi, and Playwright E2E).

---

## Branch model

| Branch | Role |
|---|---|
| `main` | Production. Publishes `ghcr.io/altered-re-union/alteredcore-website:latest` on every push. Never committed to directly — only promoted from `preprod` by a maintainer. |
| `preprod` | Integration branch. Publishes `ghcr.io/altered-re-union/alteredcore-website:preprod` on every push. All PRs from contributors target this branch. |

```
your fork / feature branch  →  PR  →  preprod  →  main
         (contributor)              (review)       (maintainer)
```

---

## Contributing a feature module

Domain features span:
- **Backend API & domain logic**: `backend/server/src/api/features/<domain>.rs` (and reusable crates in `backend/crates/`)
- **Admin REST endpoints**: `backend/server/src/api/admin/feature_admin.rs`
- **Unified Angular 22 UI**: `frontend/src/app/features/<domain>/` (and `/admin/*` under `frontend/src/app/features/admin/`)
- **Static data / E2E specs**: `features/<domain>/{data,assets,tests,e2e}/`
- **Feature registry**: `includes/features-manifest.json` (`backend/server/src/policy/features.rs`)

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
4. **Implement and wire** your feature routes, manifest entries, and Angular components.
5. **Run all local checks**:
   ```bash
   for dir in backend/crates/* backend/server; do
     (cd "$dir" && cargo test && cargo clippy --all-targets -- -D warnings)
   done
   (cd shared/card-renderer && npm ci && npm run typecheck && npm test && npm run build)
   (cd frontend && npm ci && npm run lint && npm test && npm run build)
   node --test features/*/tests/*.test.mjs
   ```
6. **Commit and push** to your fork, then open a Pull Request targeting **`preprod`**.

---

## Promoting preprod → main (maintainer only)

> **Never use a GitHub Pull Request to promote `preprod` → `main`.** GitHub will immediately suggest a reverse PR to merge `main` back into `preprod`, creating noise and potential merge pollution. Always use the command below.

When `preprod` is tested and stable:

```bash
git push origin preprod:main
```

Pushing to `main` automatically verifies and publishes `ghcr.io/altered-re-union/alteredcore-website:latest`.

---

## Code conventions

- **Rust 1.100 (edition 2024).** Keep `cargo clippy --all-targets -- -D warnings` clean across `backend/crates/*` and `backend/server`. Use Rust 2018+ module layout (`foo.rs` + `foo/`, never `mod.rs`).
- **Unified Angular 22 Full-SPA (`frontend/`).** Standalone components, signals, document-level CSS, zero Bootstrap, zero Shadow DOM.
- **Comments in English.**
- **Interface: the design system.** Every screen (public and `/admin/*`) uses `design-system/` (`--ac-*` tokens, `ac-*` classes, Angular `frontend/src/app/ui/` primitives, Lucide icons) — read [design-system/README.md](design-system/README.md) before writing UI code.
- **Security first.** Enforce CSRF (`X-CSRF-Token`) on all mutating endpoints, fail-closed SSRF DNS pinning on user/DB-configured URLs, allowlist SVG sanitization, and parameterized SQLx queries everywhere.
- **SQL checked at compile time.** Every query goes through `sql!`, which refuses to compile an unknown table or column. The build needs no database: queries are described in `backend/.sqlx`. After changing a query or the schema (`sql/`), regenerate it on an empty MySQL 8.0 and commit the result; CI fails when it is out of date:
  ```bash
  docker run -d --name sqlx-check -e MYSQL_ROOT_PASSWORD=test -e MYSQL_DATABASE=sqlx_check -p 53306:3306 mysql:8.0
  DATABASE_URL=mysql://root:test@127.0.0.1:53306/sqlx_check backend/sqlx-prepare.sh
  ```

---

## License

This project is licensed under **GPL-3.0** with an attribution requirement. If you distribute or deploy a modified version, you must keep a visible credit to **PolluxTroy** in the interface — see [LICENSE.md](LICENSE.md).

The deck builder is under the **MIT** license, and contributions to it are made under that license: see [LICENSE-DECK-BUILDER.md](LICENSE-DECK-BUILDER.md).

---

## Deployment (OCI / GHCR)

Builds and image publishing for **preprod** (push to `preprod`) and **production** (push to `main`) are automated by [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) (also runnable via `workflow_dispatch`):

1. **Verify**: checks out `alteredcore-website` and runs:
   - `cargo test` and `cargo clippy --all-targets -- -D warnings` across `backend/crates/*` and `backend/server`
   - `shared/card-renderer` (`typecheck`, `test`, `build`)
   - `frontend` (`lint` + `i18n:check`, `test`, `build`)
   - `node --test features/*/tests/*.test.mjs`
2. **Build & Publish**: builds the multi-stage non-root `Dockerfile` with Docker Buildx and pushes to `ghcr.io/altered-re-union/alteredcore-website`:
   - `preprod` + `sha-<short>` on `preprod`
   - `latest` + `sha-<short>` on `main`
3. **Host convergence**: `AlteredOps` reconcilers pull the updated image tag (`preprod` on `preprod-1`, `latest` on prod), inject runtime secrets from Scaleway Secret Manager, and `alteredcore-server` applies idempotent SQL migrations automatically on startup.
