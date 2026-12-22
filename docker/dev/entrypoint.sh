#!/usr/bin/env bash
# Dev container entrypoint for `altered-website` (altered-dev-environment Aspire stack).
#
# Responsibilities:
#   1. Ensure writable runtime directories (`uploads/`, `/var/cache/search`).
#   2. Build `@alteredcore/card-renderer` & Angular 22 `frontend/` when
#      `frontend/dist/app-manifest.json` is absent (or `AC_DEV_BUILD_FRONTEND=1`).
#   3. Build `alteredcore-server` (caching the release binary in the persistent target volume).
#   4. `exec` `alteredcore-server` listening on `${BIND_ADDR:-0.0.0.0}:${PORT:-8080}`.
set -euo pipefail

WEBSITE_DIR="${AC_SITE_ROOT:-/workspace/alteredcore-website}"
SERVER_DIR="${WEBSITE_DIR}/backend/server"
TARGET_DIR="${CARGO_TARGET_DIR:-${SERVER_DIR}/target}"
PROFILE="${AC_DEV_CARGO_PROFILE:-release}"

mkdir -p "${UPLOADS_DIR:-${WEBSITE_DIR}/uploads}" "${INDEX__HTTP__CACHE_DIR:-/var/cache/search}"

# 1) Build Angular 22 SPA bundle if manifest is absent (or forced).
manifest_file="${WEBSITE_DIR}/frontend/dist/app-manifest.json"
if [ ! -f "${manifest_file}" ] || [ "${AC_DEV_BUILD_FRONTEND:-0}" = "1" ]; then
    if [ ! -f "${WEBSITE_DIR}/shared/card-renderer/dist/index.js" ] || [ "${AC_DEV_BUILD_FRONTEND:-0}" = "1" ]; then
        echo "[dev-entrypoint] building @alteredcore/card-renderer..."
        (
            cd "${WEBSITE_DIR}/shared/card-renderer"
            if [ ! -d node_modules ] || [ ! -x node_modules/.bin/tsc ]; then
                npm ci --no-audit --no-fund
            fi
            npm run build
        )
    fi

    echo "[dev-entrypoint] building Angular 22 SPA (frontend/)..."
    (
        cd "${WEBSITE_DIR}/frontend"
        if [ ! -x node_modules/.bin/ng ]; then
            npm ci --no-audit --no-fund
        fi
        npm run build
    )
else
    echo "[dev-entrypoint] frontend/dist/app-manifest.json present; skipping SPA build (set AC_DEV_BUILD_FRONTEND=1 to rebuild)."
fi

# 2) Build alteredcore-server (cached across restarts via persistent Cargo target volume).
export CARGO_TARGET_DIR="${TARGET_DIR}"
if [ "${PROFILE}" = "debug" ]; then
    echo "[dev-entrypoint] building alteredcore-server (debug)..."
    cargo build --manifest-path "${SERVER_DIR}/Cargo.toml"
    SERVER_BIN="${TARGET_DIR}/debug/alteredcore-server"
else
    echo "[dev-entrypoint] building alteredcore-server (release)..."
    cargo build --manifest-path "${SERVER_DIR}/Cargo.toml" --release
    SERVER_BIN="${TARGET_DIR}/release/alteredcore-server"
fi

echo "[dev-entrypoint] launching alteredcore-server on ${BIND_ADDR:-0.0.0.0}:${PORT:-8080}..."
exec "${SERVER_BIN}" "$@"
