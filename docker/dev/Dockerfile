# syntax=docker/dockerfile:1

# Development image for the unified AlteredCore website + embedded SearchApi server,
# used by the `altered-dev-environment` (.NET Aspire) orchestrator (`altered-website`).
#
# Build context is THIS folder (`docker/dev/`), shipping no app source. At runtime
# `apphost.cs` bind-mounts:
#   - alteredcore-website -> /workspace/alteredcore-website (rw)
#   - SearchApi           -> /workspace/SearchApi           (ro)
# and attaches persistent volumes for:
#   - /workspace/alteredcore-website/backend/server/target  (Cargo build cache)
#   - /workspace/alteredcore-website/frontend/node_modules  (Linux npm packages)
#   - /var/cache/search                                     (SearchApi HTTP index cache)

FROM node:22-bookworm-slim AS node22

FROM rust:1.100-bookworm

# Install pinned Node 22 + npm from the matching Debian Bookworm image (no external scripts).
COPY --from=node22 /usr/local/bin/node /usr/local/bin/node
COPY --from=node22 /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -sf /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -sf /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates \
      clang \
      curl \
      default-mysql-client \
      pkg-config \
 && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /var/cache/search /workspace/alteredcore-website /workspace/SearchApi

COPY entrypoint.sh /usr/local/bin/dev-entrypoint.sh
# Belt-and-suspenders: strip any CR if checked out with CRLF on Windows.
RUN sed -i 's/\r$//' /usr/local/bin/dev-entrypoint.sh \
 && chmod 0755 /usr/local/bin/dev-entrypoint.sh

WORKDIR /workspace/alteredcore-website

EXPOSE 8080

ENTRYPOINT ["/usr/local/bin/dev-entrypoint.sh"]
