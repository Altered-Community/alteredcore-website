#!/usr/bin/env bash
# Refreshes backend/.sqlx, the query descriptions `sql!` is checked against without a database.
# Run it after changing a query or the schema: DATABASE_URL must be an EMPTY MySQL 8.0 database, e.g.
#   docker run -d --name sqlx-check -e MYSQL_ROOT_PASSWORD=test -e MYSQL_DATABASE=sqlx_check -p 53306:3306 mysql:8.0
#   DATABASE_URL=mysql://root:test@127.0.0.1:53306/sqlx_check ./sqlx-prepare.sh
set -euo pipefail
cd "$(dirname "$0")"
: "${DATABASE_URL:?an empty MySQL database}"

# stack-tools only installs the schema: it must build before the queries are checked.
cargo run --quiet --locked -p stack-tools --example check_schema

rm -rf .sqlx && mkdir .sqlx
touch server/src/lib.rs
SQLX_OFFLINE=false SQLX_OFFLINE_DIR="$PWD/.sqlx" cargo check --locked -p alteredcore-server
echo "$(ls .sqlx | wc -l) queries checked"
