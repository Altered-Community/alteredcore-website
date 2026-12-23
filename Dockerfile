# syntax=docker/dockerfile:1

# Production immutable OCI image for ghcr.io/altered-community/alteredcore-website
# Unified Rust (Axum 0.8 + SQLx MySQL 8.0 + embedded SearchApi crates) + Angular 22 Full-SPA.
# Zero PHP, zero Apache.
#
# Local build:
#   docker build -t ghcr.io/altered-community/alteredcore-website:local .

# ==============================================================================
# Stage 1: Build @alteredcore/card-renderer + unified Angular 22 Full-SPA
# ==============================================================================
FROM node:22-slim AS frontend-builder

WORKDIR /build

# Copy lockfiles first for Docker layer caching
COPY shared/card-renderer/package.json shared/card-renderer/package-lock.json ./shared/card-renderer/
COPY frontend/package.json frontend/package-lock.json ./frontend/

RUN --mount=type=cache,id=npm-cache,target=/root/.npm \
    (cd shared/card-renderer && npm ci --no-audit --no-fund) \
 && (cd frontend && npm ci --no-audit --no-fund)

# Copy build inputs: shared card renderer, design-system breakpoints, features manifest, Angular app
COPY shared/card-renderer ./shared/card-renderer
COPY includes/features-manifest.json ./includes/features-manifest.json
COPY design-system/tokens ./design-system/tokens
COPY frontend ./frontend

# Build @alteredcore/card-renderer first (writes shared/card-renderer/dist/* and
# assets/js/card-renderer/altered-card.js), then build the Angular 22 SPA
# (writes frontend/dist/browser/* and frontend/dist/app-manifest.json).
RUN (cd shared/card-renderer && npm run build) \
 && (cd frontend && npm run build)

# ==============================================================================
# Stage 2: Build alteredcore-server (Rust 1.100, edition 2024, embedded SearchApi crates)
# ==============================================================================
FROM rust:1.100-bookworm AS backend-builder

WORKDIR /workspace/alteredcore-website/backend

# 2a. Copy manifests and lockfile only to pre-build & cache third-party dependencies.
# Keep `cli-indexer` as a manifest + dummy entrypoint so unrelated CLI edits do not invalidate cache.
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/server/Cargo.toml ./server/
COPY backend/crates/cli-indexer/Cargo.toml ./crates/cli-indexer/
COPY backend/crates/content-html/Cargo.toml ./crates/content-html/
COPY backend/crates/deck-image/Cargo.toml ./crates/deck-image/
COPY backend/crates/deckfmt/Cargo.toml ./crates/deckfmt/
COPY backend/crates/events-sync/Cargo.toml ./crates/events-sync/
COPY backend/crates/index-core/Cargo.toml ./crates/index-core/
COPY backend/crates/integrations/Cargo.toml ./crates/integrations/
COPY backend/crates/safe-http/Cargo.toml ./crates/safe-http/
COPY backend/crates/stack-tools/Cargo.toml ./crates/stack-tools/
COPY backend/crates/uniques-http-api/Cargo.toml ./crates/uniques-http-api/

RUN mkdir -p \
        server/src \
        crates/cli-indexer/src \
        crates/content-html/src \
        crates/deck-image/src \
        crates/deckfmt/src \
        crates/events-sync/src \
        crates/index-core/src \
        crates/integrations/src \
        crates/safe-http/src \
        crates/stack-tools/src \
        crates/uniques-http-api/src \
 && touch \
        server/src/lib.rs \
        crates/cli-indexer/src/lib.rs \
        crates/content-html/src/lib.rs \
        crates/deck-image/src/lib.rs \
        crates/deckfmt/src/lib.rs \
        crates/events-sync/src/lib.rs \
        crates/index-core/src/lib.rs \
        crates/integrations/src/lib.rs \
        crates/safe-http/src/lib.rs \
        crates/stack-tools/src/lib.rs \
        crates/uniques-http-api/src/lib.rs \
 && printf 'fn main() {}\n' > crates/cli-indexer/src/main.rs \
 && printf 'fn main() {}\n' > crates/uniques-http-api/src/main.rs \
 && printf 'fn main() {}\n' > server/src/main.rs

RUN --mount=type=cache,id=cargo-registry,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,id=cargo-git,target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,id=cargo-target,target=/workspace/alteredcore-website/backend/target,sharing=locked \
    cargo build --release --locked -p alteredcore-server

# 2b. Copy real sources and compile-time embedded JSON assets
# (`include_str!` in server/src/policy/features.rs and server/src/api/features/cards.rs).
COPY backend/crates ./crates
COPY backend/server/src ./server/src
COPY includes/features-manifest.json /workspace/alteredcore-website/includes/features-manifest.json
COPY features/cards/data/keyword_codes.json /workspace/alteredcore-website/features/cards/data/keyword_codes.json

RUN --mount=type=cache,id=cargo-registry,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,id=cargo-git,target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,id=cargo-target,target=/workspace/alteredcore-website/backend/target,sharing=locked \
    touch \
        server/src/lib.rs \
        server/src/main.rs \
        crates/content-html/src/lib.rs \
        crates/deck-image/src/lib.rs \
        crates/deckfmt/src/lib.rs \
        crates/events-sync/src/lib.rs \
        crates/index-core/src/lib.rs \
        crates/integrations/src/lib.rs \
        crates/safe-http/src/lib.rs \
        crates/stack-tools/src/lib.rs \
        crates/uniques-http-api/src/lib.rs \
        crates/uniques-http-api/src/main.rs \
 && cargo build --release --locked -p alteredcore-server \
 && mkdir -p /out \
 && cp target/release/alteredcore-server /out/alteredcore-server

# ==============================================================================
# Stage 3: Minimal non-root Debian runtime (zero PHP, zero Apache)
# ==============================================================================
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --uid 10001 --shell /usr/sbin/nologin app

WORKDIR /app

# Server binary
COPY --from=backend-builder /out/alteredcore-server /app/alteredcore-server

# Static assets under AC_STATIC_DIR=/app/static
COPY --from=frontend-builder /build/frontend/dist /app/static/frontend/dist
COPY assets /app/static/assets
COPY --from=frontend-builder /build/assets/js/card-renderer/altered-card.js /app/static/assets/js/card-renderer/altered-card.js
COPY design-system/css /app/static/design-system/css
COPY design-system/fonts /app/static/design-system/fonts
COPY design-system/icons /app/static/design-system/icons
COPY design-system/js /app/static/design-system/js
COPY design-system/tokens /app/static/design-system/tokens
COPY css /app/static/css
COPY js /app/static/js
COPY docker/stack/reunion-logo.png /app/static/docker/stack/reunion-logo.png

# Site root metadata, SQL migrations, feature JSON data, and server-side feature assets under AC_SITE_ROOT=/app
COPY sql /app/sql
COPY data /app/data
COPY includes/features-manifest.json /app/includes/features-manifest.json
COPY features/cards/data /app/features/cards/data
COPY features/cards/assets /app/features/cards/assets
COPY features/events/data /app/features/events/data
COPY features/ownership/assets /app/features/ownership/assets
COPY docker/stack/community-decks.json /app/docker/stack/community-decks.json

# Symlink /app/design-system and /app/assets to /app/static/* so AC_SITE_ROOT lookups
# (`config.rs::design_tokens_css_path`, `deck-image::AssetPaths::from_site_root`) share
# static files without duplication, and prepare writable runtime dirs for UID 10001 (`app`).
RUN find /app/static/design-system -type f \( -name 'build.mjs' -o -name 'package*.json' \) -delete \
 && ln -s /app/static/design-system /app/design-system \
 && ln -s /app/static/assets /app/assets \
 && mkdir -p /data/uploads /var/cache/search /app/features/tournaments/data \
 && chown -R app:app /data/uploads /var/cache/search /app/data /app/features/cards/data /app/features/events/data /app/features/tournaments/data \
 && chmod 0755 /app/alteredcore-server

ENV BIND_ADDR=0.0.0.0 \
    PORT=8080 \
    AC_SITE_ROOT=/app \
    AC_STATIC_DIR=/app/static \
    AC_FEATURES_MANIFEST=/app/includes/features-manifest.json \
    AC_SQL_DIR=/app/sql \
    AC_DATA_DIR=/app/data \
    UPLOADS_DIR=/data/uploads \
    INDEX__HTTP__CACHE_DIR=/var/cache/search \
    RUST_LOG=info,alteredcore_server=info,tower_http=info

USER app

EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
    CMD ["curl", "-fsS", "http://127.0.0.1:8080/healthz/live"]

ENTRYPOINT ["/app/alteredcore-server"]
