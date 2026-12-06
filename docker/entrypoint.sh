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

# Seed initial local super-admin when AC_INIT_ADMIN_PASSWORD is provided and no admin exists yet
# (matches sql/bootstrap.php ADM-007 contract; defaulted to 'admin' only in local dev compose files).
if [ -n "${AC_INIT_ADMIN_PASSWORD:-}" ] && [ -f /var/www/html/config.local.php ]; then
    php <<'PHP' || echo "[entrypoint] WARNING: initial admin seed did not complete cleanly; starting Apache anyway." >&2
<?php
$pw = getenv('AC_INIT_ADMIN_PASSWORD');
if (!is_string($pw) || $pw === '') {
    exit(0);
}
require_once '/var/www/html/config.php';
if (!defined('DB_HOST') || !defined('DB_NAME') || !defined('DB_USER') || !defined('DB_PASS')) {
    exit(0);
}
$prefix = defined('DB_PREFIX') ? (string)DB_PREFIX : '';
if (!preg_match('/^[a-zA-Z0-9_]*$/', $prefix)) {
    fwrite(STDERR, "[entrypoint] ERROR: invalid DB_PREFIX.\n");
    exit(1);
}
$pdo = new PDO(
    'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
    DB_USER,
    DB_PASS,
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);
$count = (int)$pdo->query("SELECT COUNT(*) FROM `{$prefix}users` WHERE is_admin = 1")->fetchColumn();
if ($count > 0) {
    exit(0);
}
$hash = password_hash($pw, PASSWORD_DEFAULT);
$stmt = $pdo->prepare(
    "INSERT INTO `{$prefix}users` (is_admin, group_id, admin_username, admin_password_hash, lang_pref, kc_token_expiry, created_at, updated_at) "
    . "VALUES (1, (SELECT id FROM `{$prefix}user_groups` WHERE id = 1 LIMIT 1), :u, :h, 'en', 0, NOW(), NOW())"
);
$stmt->execute([':u' => 'admin', ':h' => $hash]);
echo "[entrypoint] seeded initial local super-admin account 'admin'.\n";
PHP
fi
unset AC_INIT_ADMIN_PASSWORD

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
