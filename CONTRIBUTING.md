# Contributing to AlteredCore

## Quick start

```bash
git clone https://github.com/Altered-Community/alteredcore-website.git
cd alteredcore-website
git checkout dev
cp config.local.php.example config.local.php
docker compose up --build
```

The site runs at **http://localhost:8080**. phpMyAdmin is available at **http://localhost:8081**. The project folder is mounted into the container — file edits are served immediately without rebuilding.

Log in at **http://localhost:8080/admin** with `admin` / `admin` (pre-seeded — change the password before any public deployment).

---

## Branch model

| Branch | Role |
|---|---|
| `main` | Production-ready code. Deployed to the live server via FTP. Never committed to directly — only promoted from `dev` by a maintainer. |
| `dev` | Integration branch. All PRs from contributors target this branch. |

```
your fork / feature branch  →  PR  →  dev  →  PR  →  main
         (contributor)              (review)    (maintainer)
```

---

## Contributing a feature module

Domain features live under `features/<domain>/` and are wired in `includes/features.php`. Front-end SPAs live under `frontend/<name>/`.

### Workflow

1. **Fork** the repository on GitHub.
2. **Clone your fork** and check out `dev`:
   ```bash
   git clone https://github.com/YOUR_USERNAME/alteredcore-website.git
   cd alteredcore-website
   git checkout dev
   ```
3. **Create a branch**:
   ```bash
   git checkout -b feature/my-feature
   ```
4. **Add or edit your module** under `features/<domain>/` and declare its pages, admin sections, assets, and API routes in `includes/features.php` (`featureDefinitions()` and `featureApiRoutes()`).
5. **Test locally** against the Docker stack and run `php tests/run.php`.
6. **Commit your changes:**
   ```bash
   git add features/my-feature/ includes/features.php
   git commit -m "my-feature: short description"
   git push origin feature/my-feature
   ```
7. **Open a Pull Request** targeting **`preprod`** (or **`dev`**).

---

## Contributing a core change (external developer)

For bug fixes or improvements to the core site (not a feature module):

1. Fork the repository, check out `dev`, create a branch:
   ```bash
   git checkout -b fix/my-fix
   ```
2. Make your changes, commit, push to your fork.
3. Open a Pull Request targeting **`dev`**.

---

## Promoting dev → main (maintainer only)

> **Never use a GitHub Pull Request to promote `dev` → `main`.** GitHub will immediately suggest a reverse PR to merge `main` back into `dev`, creating noise and potential merge pollution. Always use the command below.

When `dev` is tested and stable:

```bash
git push origin dev:main
# Then: git ftp push (see FTP deployment below)
```

---

## Code conventions

- **PHP 8.4.** Production and preprod run PHP 8.4.27 (Docker image php:8.4.27-apache). PHP 8 syntax is fine; keep new code free of PHP 8.5-only features.
- **No framework, no Composer.** No build step, no external dependencies. The project is intentionally plain PHP — keep it that way.
- **Comments in English.**
- **Interface: the design system.** Every screen uses `design-system/` (read its `README.md`): colours, sizes, radii and shadows come from the `--ac-*` tokens (`design-system/tokens/tokens.css`, the only file with raw values), components are the `ac-*` classes, icons are Lucide (`ac_icon('name')`). Light/dark and pointer/touch are handled by the tokens: no `[data-theme]` rule in page, theme or feature CSS. CSS files: (1) `design-system/`: tokens and shared components; (2) `css/style.css`: shell and core pages; (3) `themes/azure/`: header, menu and footer templates and their CSS; (4) `features/*/assets/*.css`: feature-specific layout, built from tokens. `php tests/run.php` rejects hard-coded colours. Designing with Claude (`/design`): `design-system/WORKFLOW.md`.
- **Keep domain code in `features/`.** Only put genuinely site-wide infrastructure (auth, routing, theming) in core (`includes/`, `admin/`, `pages/`). Domain pages, admin sections, and `/api/<domain>/` endpoints belong in `features/<domain>/`.
- **Keep it simple.** The goal is a site anyone can run on basic shared hosting — no root access, no CLI tools beyond PHP, just FTP and a database panel.

---

## License

This project is licensed under **GPL-3.0** with an attribution requirement. If you distribute or deploy a modified version, you must keep a visible credit to **PolluxTroy** in the interface — see [LICENSE.md](LICENSE.md).

---

## FTP deployment

Deployment uses **git-ftp**, which uploads only files that changed since the last deploy.

```bash
# Install (once)
sudo apt install git-ftp   # Debian/Ubuntu
brew install git-ftp       # macOS

# Store credentials in git config (once per machine — stored locally, never committed)
git config git-ftp.url      ftp://ftp.example.com/public_html/
git config git-ftp.user     ftpuser
git config git-ftp.password ftppassword

# First deploy from main
git checkout main
git ftp init

# Subsequent deploys (after promoting dev → main)
git ftp push
```

The `.git-ftp-ignore` file at the repository root lists **tracked files** that should never be uploaded to the server. Files already in `.gitignore` are not tracked by git and therefore invisible to git-ftp — no need to list them twice.

```
docker/
docker-compose.yml
Dockerfile
README.md
LICENSE.md
CONTRIBUTING.md
git-manager.py
```

If a feature has its own instance-specific config, add it here too (e.g. `features/<domain>/config.local.php`).

### Credentials

Store FTP credentials in the **local** git config (`.git/config` in your clone — never committed):

```bash
git config git-ftp.url      ftp://ftp.example.com/public_html/
git config git-ftp.user     ftpuser
git config git-ftp.password ftppassword
```

Never use `git config --global` for credentials — that would expose them to every repository on your machine. Alternatively, store them in `~/.netrc` (chmod 600) or pass them via the `GIT_FTP_USER` / `GIT_FTP_PASSWORD` environment variables (useful in CI pipelines).

### Multiple servers (scopes)

Use named scopes when you have more than one target (e.g. staging + production):

```bash
git config git-ftp.production.url      ftp://ftp.example.com/public_html/
git config git-ftp.production.user     ftpuser
git config git-ftp.production.password secret

git config git-ftp.staging.url      ftp://staging.example.com/public_html/
git config git-ftp.staging.user     ftpuser2
git config git-ftp.staging.password secret2

git ftp push --scope production
git ftp push --scope staging
git ftp init --scope staging    # first-time deploy to that scope
```

**Never run `git ftp init` on a live server** that already has config files — use `git ftp push`. The `init` command marks the current git state as deployed but does not overwrite server-only files.

Files not tracked in git (like `uploads/`) are never touched by git-ftp and are always preserved.
