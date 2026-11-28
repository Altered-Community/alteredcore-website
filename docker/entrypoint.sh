#!/bin/bash
# Web container entrypoint: apply pending DB migrations, then run Apache.
#
# Migrations are tracked in {prefix}schema_migrations and authored idempotently, so
# running sql/migrate.php on every start is safe and a no-op once up to date. The DB
# is expected reachable by now (compose: depends_on service_healthy; Aspire: WaitFor
# the DB resource). If migrations don't complete cleanly we still start Apache, so a
# transient hiccup doesn't crash-loop the site — the failure is logged for the dev.
set -e

run_migration() {
    echo "[entrypoint] applying $1..."
    if ! php "/var/www/html/sql/$2"; then
        echo "[entrypoint] WARNING: $1 did not complete cleanly; starting Apache anyway." >&2
    fi
}
run_migration "DB migrations" migrate.php

# Local / CI stack only: production menu, site name and logo (once),
# and public decks for the community lists.
if [ "${AC_STACK_SEED:-}" = "1" ]; then
    php /var/www/html/docker/stack/seed.php || echo "[entrypoint] WARNING: stack seed failed." >&2
    php /var/www/html/docker/stack/seed-decks.php || echo "[entrypoint] WARNING: community decks seed failed." >&2
fi

# Local stack, opt-in: public content of production (news, pages, settings, images), once.
if [ "${AC_STACK_MIRROR:-}" = "1" ]; then
    php /var/www/html/docker/stack/mirror-prod.php || echo "[entrypoint] WARNING: production mirror failed." >&2
fi

# Local / CI stack only: test spots of hidden-creatures for its e2e specs (its real spots stay in
# the admin, out of the repository).
if [ "${AC_STACK_SEED:-}" = "1" ]; then
    php /var/www/html/features/hidden-creatures/e2e/fixtures.php \
        || echo "[entrypoint] WARNING: hidden-creatures fixtures failed." >&2
fi

exec apache2-foreground
