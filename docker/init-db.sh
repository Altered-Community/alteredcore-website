#!/bin/bash
# First-init only (runs from /docker-entrypoint-initdb.d on a fresh data volume):
#   1. Import schema.sql (substituting {prefix} with DB_PREFIX).
#   2. Create {prefix}schema_migrations and BASELINE every sql/migration_*.sql —
#      i.e. record them as applied WITHOUT running them. schema.sql already reflects
#      the current schema, so the migrations (which upgrade OLDER DBs) must not be
#      replayed here. Migrations added later are applied by sql/migrate.php against
#      the existing DB (see that script).
#   3. Optionally seed the initial local `admin` super-admin (ADM-007 contract) if
#      AC_INIT_ADMIN_PASSWORD_HASH or AC_INIT_ADMIN_PASSWORD (when php/htpasswd is
#      available) is provided and no `is_admin = 1` row exists yet. In the standard
#      MySQL/MariaDB image without php/htpasswd, docker/entrypoint.sh (web container)
#      or sql/bootstrap.php performs the bcrypt hashing and insert.
set -e

# Run in a subshell so strict options, shopt, locale, and env vars stay isolated
# even when MySQL/MariaDB's entrypoint sources this file instead of executing it.
(
    set -euo pipefail

    PREFIX="${DB_PREFIX:-}"
    if [[ ! "${PREFIX}" =~ ^[a-zA-Z0-9_]*$ ]]; then
        echo "[init-db] ERROR: invalid DB_PREFIX '${PREFIX}' (must match ^[a-zA-Z0-9_]*$)." >&2
        exit 1
    fi

    if command -v mariadb >/dev/null 2>&1; then
        DB_CLI="mariadb"
    elif command -v mysql >/dev/null 2>&1; then
        DB_CLI="mysql"
    else
        echo "[init-db] ERROR: neither 'mariadb' nor 'mysql' CLI client found in PATH." >&2
        exit 1
    fi

    DB_USER="${MYSQL_USER:-${MARIADB_USER:-}}"
    DB_PASS="${MYSQL_PASSWORD:-${MARIADB_PASSWORD:-}}"
    DB_NAME="${MYSQL_DATABASE:-${MARIADB_DATABASE:-}}"
    if [ -z "${DB_USER}" ] || [ -z "${DB_NAME}" ]; then
        echo "[init-db] ERROR: MYSQL_USER/MARIADB_USER and MYSQL_DATABASE/MARIADB_DATABASE must be set." >&2
        exit 1
    fi

    if [ -n "${DB_PASS}" ]; then
        export MYSQL_PWD="${DB_PASS}"
    fi
    DB_ARGS=("-u${DB_USER}" "${DB_NAME}")

    echo "[init-db] Importing schema.sql (prefix: ${PREFIX}, client: ${DB_CLI})..."
    sed "s/{prefix}/${PREFIX}/g" /tmp/sql/schema.sql | "${DB_CLI}" "${DB_ARGS[@]}"

    echo "[init-db] Creating ${PREFIX}schema_migrations and baselining existing migrations..."
    "${DB_CLI}" "${DB_ARGS[@]}" <<SQL
CREATE TABLE IF NOT EXISTS \`${PREFIX}schema_migrations\` (
  filename VARCHAR(255) NOT NULL PRIMARY KEY,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
SQL

    export LC_ALL=C
    shopt -s nullglob
    for file in /tmp/sql/migration_*.sql; do
        [ -e "${file}" ] || continue
        name="$(basename "${file}")"
        if [[ ! "${name}" =~ ^[a-zA-Z0-9._-]+$ ]]; then
            echo "[init-db] ERROR: unsafe migration filename '${name}'." >&2
            exit 1
        fi
        echo "[init-db] Baselining migration: ${name}"
        "${DB_CLI}" "${DB_ARGS[@]}" -e "INSERT IGNORE INTO \`${PREFIX}schema_migrations\` (filename) VALUES ('${name}');"
    done

    ADMIN_HASH=""
    if [ -n "${AC_INIT_ADMIN_PASSWORD_HASH:-}" ]; then
        if [[ ! "${AC_INIT_ADMIN_PASSWORD_HASH}" =~ ^\$(2[aby]|argon2id?)\$ ]]; then
            echo "[init-db] ERROR: AC_INIT_ADMIN_PASSWORD_HASH must be a bcrypt (\$2y\$) or Argon2 hash." >&2
            exit 1
        fi
        ADMIN_HASH="${AC_INIT_ADMIN_PASSWORD_HASH}"
    elif [ -n "${AC_INIT_ADMIN_PASSWORD:-}" ]; then
        if command -v php >/dev/null 2>&1; then
            ADMIN_HASH="$(php -r 'echo password_hash((string)getenv("AC_INIT_ADMIN_PASSWORD"), PASSWORD_DEFAULT);')"
        elif command -v htpasswd >/dev/null 2>&1; then
            ADMIN_HASH="$(printf '%s' "${AC_INIT_ADMIN_PASSWORD}" | htpasswd -niBC 10 "" | sed 's/^://' | tr -d '\r\n')"
        else
            echo "[init-db] NOTE: AC_INIT_ADMIN_PASSWORD is set, but no bcrypt helper (php/htpasswd) is installed in the DB image; web entrypoint / sql/bootstrap.php will seed the initial admin."
        fi
    fi

    if [ -n "${ADMIN_HASH}" ]; then
        admin_count="$("${DB_CLI}" -N -s "${DB_ARGS[@]}" -e "SELECT COUNT(*) FROM \`${PREFIX}users\` WHERE is_admin = 1;")"
        if [ "${admin_count}" = "0" ]; then
            esc_hash="${ADMIN_HASH//\\/\\\\}"
            esc_hash="${esc_hash//\'/\'\'}"
            echo "[init-db] Seeding initial local super-admin account 'admin'..."
            "${DB_CLI}" "${DB_ARGS[@]}" <<SQL
INSERT INTO \`${PREFIX}users\` (is_admin, group_id, admin_username, admin_password_hash, lang_pref, kc_token_expiry, created_at, updated_at)
VALUES (1, (SELECT id FROM \`${PREFIX}user_groups\` WHERE id = 1 LIMIT 1), 'admin', '${esc_hash}', 'en', 0, NOW(), NOW());
SQL
        fi
    fi

    unset MYSQL_PWD
    echo "[init-db] Done."
)
