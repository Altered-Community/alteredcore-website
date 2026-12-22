<?php
require_once __DIR__ . '/../sql/split.php';

$root = dirname(__DIR__);

// 1. Multiple simple statements separated by semicolons
assertSame(
    ['SELECT 1', 'SELECT 2', 'DELETE FROM t WHERE id = 3'],
    sqlSplitStatements("SELECT 1;\nSELECT 2; DELETE FROM t WHERE id = 3; "),
    'splits simple statements and ignores trailing whitespace'
);

// 2. Semicolons inside single quotes, doubled single quotes, backslash escapes, double quotes, and backticks
assertSame(
    [
        "INSERT INTO t VALUES ('a; b', 'it''s; fine', 'a\\'; b')",
        'INSERT INTO "semi;col" VALUES ("x;y")',
        'CREATE TABLE `weird;name` (id INT)',
    ],
    sqlSplitStatements(
        "INSERT INTO t VALUES ('a; b', 'it''s; fine', 'a\\'; b');\n"
        . "INSERT INTO \"semi;col\" VALUES (\"x;y\");\n"
        . 'CREATE TABLE `weird;name` (id INT);'
    ),
    'ignores semicolons inside quotes and backtick identifiers'
);

// 3. -- comments stripped outside quotes, preserved inside single-quoted literals
assertSame(
    [
        'SELECT 1',
        "INSERT INTO t VALUES ('-- not a comment; stay intact')",
    ],
    sqlSplitStatements(
        "-- leading comment; ignored\n"
        . "SELECT 1; -- trailing comment; ignored\n"
        . "INSERT INTO t VALUES ('-- not a comment; stay intact');\n"
        . '-- eof comment without newline'
    ),
    'strips -- comments outside quotes while preserving -- inside string literals'
);

// 3b. Arithmetic `--` without trailing whitespace and /* ... */ block comments (WPC-028)
assertSame(
    ['SELECT 1--2', 'SELECT 1', '/*!50000 SELECT 1; */'],
    sqlSplitStatements("SELECT 1--2;\nSELECT/* semi; colon */1;\n/*!50000 SELECT 1; */;"),
    'preserves arithmetic 1--2, strips /* ... */ containing semicolons as token separator, preserves /*! ... */ executable comments'
);

// 4. Real SQL schema and ALL migration files split cleanly (WPC-029)
$schemaStmts = sqlSplitStatements((string)file_get_contents($root . '/sql/schema.sql'));
assertSame(true, count($schemaStmts) >= 40, 'schema.sql splits into all statements (' . count($schemaStmts) . ')');

$migrationFiles = glob($root . '/sql/migration_*.sql') ?: [];
sort($migrationFiles, SORT_STRING);
assertSame(true, count($migrationFiles) >= 19, 'discovers all sql/migration_*.sql files (' . count($migrationFiles) . ')');

$allStmts = $schemaStmts;
$countsByFile = [];
foreach ($migrationFiles as $mf) {
    $base = basename($mf);
    $stmts = sqlSplitStatements((string)file_get_contents($mf));
    $countsByFile[$base] = count($stmts);
    if ($base !== 'migration_001_example.sql') {
        assertSame(true, count($stmts) >= 1, "{$base} splits into at least 1 statement (" . count($stmts) . ')');
    }
    $allStmts = array_merge($allStmts, $stmts);
}
assertSame(true, ($countsByFile['migration_011_feature_tables.sql'] ?? 0) >= 10, 'migration_011 splits into >= 10 statements');
assertSame(3, $countsByFile['migration_012_consolidate_feature_settings.sql'] ?? 0, 'migration_012 splits into 3 statements');
assertSame(2, $countsByFile['migration_013_hero_tier_list_nav.sql'] ?? 0, 'migration_013 splits into 2 statements');
assertSame(1, $countsByFile['migration_014_admin_feature_permissions.sql'] ?? 0, 'migration_014 splits into 1 statement');
assertSame(3, $countsByFile['migration_015_features_admin.sql'] ?? 0, 'migration_015 splits into 3 statements');
assertSame(5, $countsByFile['migration_018_users_local_remember_index.sql'] ?? 0, 'migration_018 splits into 5 idempotent PREPARE statements');
assertSame(1, $countsByFile['migration_019_login_rate_limit.sql'] ?? 0, 'migration_019 splits into 1 CREATE TABLE statement');

$unquotedPlugin = [];
foreach ($schemaStmts as $stmt) {
    if (preg_match('/(?<!`)\{prefix\}plugin_[a-z0-9_]+/', $stmt, $um)) {
        $unquotedPlugin[] = $um[0];
    }
}
assertSame([], $unquotedPlugin, 'schema.sql backtick-quotes every {prefix}plugin_* SQL identifier (WPC-028)');
assertTrue(
    str_contains((string)file_get_contents($root . '/sql/schema.sql'), 'CREATE TABLE IF NOT EXISTS `{prefix}login_rate_limit`'),
    'schema.sql defines {prefix}login_rate_limit (WPC-007)'
);
if (is_file($root . '/bin/plugins.php')) {
    $schemaSrc = (string)file_get_contents($root . '/sql/schema.sql');
    assertTrue(str_contains($schemaSrc, 'CREATE TABLE IF NOT EXISTS `{prefix}plugins`'), 'schema.sql keeps {prefix}plugins while bin/plugins.php exists');
    assertTrue(str_contains((string)file_get_contents($root . '/includes/db.php'), 'function qp('), 'includes/db.php keeps qp() while bin/plugins.php exists');
    assertTrue(str_contains((string)file_get_contents($root . '/config.php'), "define('CARDS_DISPLAY_PER_PAGE'"), 'config.php keeps CARDS_DISPLAY_PER_PAGE while plugins/ exists');
    assertTrue(str_contains((string)file_get_contents($root . '/config.php'), "define('MOBILE_HEADER_MODE'"), 'config.php keeps MOBILE_HEADER_MODE while legacy header uses it');
}
if (is_file($root . '/includes/_plugin_router.php')) {
    assertTrue(
        str_contains((string)file_get_contents($root . '/includes/.htaccess'), '<Files "_plugin_router.php">'),
        'includes/.htaccess grants _plugin_router.php while /papi/* rewrites to it'
    );
}
if (is_file($root . '/includes/spa.php') && str_contains((string)file_get_contents($root . '/includes/spa.php'), 'dsShadowStylesheets(')) {
    assertTrue(str_contains((string)file_get_contents($root . '/design-system/php/ui.php'), 'function dsShadowStylesheets('), 'design-system/php/ui.php keeps dsShadowStylesheets() while includes/spa.php calls it');
}
if (is_file($root . '/js/altered-core-host.js')) {
    assertTrue(
        str_contains((string)file_get_contents($root . '/design-system/css/base.css'), '.ac-plugin-root'),
        'design-system/css/base.css keeps .ac-plugin-root while js/altered-core-host.js mounts it'
    );
}
$functionsSrc = (string)file_get_contents($root . '/includes/functions.php');
if (!str_contains($functionsSrc, 'function acScalarStr(')) {
    require_once $root . '/auth/_local-helpers.php';
    assertTrue(function_exists('apiJsonBody'), 'auth/_local-helpers.php makes apiJsonBody() available to auth endpoints');
    assertTrue(function_exists('acScalarStr'), 'auth/_local-helpers.php makes acScalarStr() available to auth endpoints');
    assertTrue(function_exists('canViewAdminPanelEffective'), 'auth/_local-helpers.php makes canViewAdminPanelEffective() available to auth endpoints');
} else {
    assertTrue(str_contains($functionsSrc, 'function canViewAdminPanelEffective('), 'includes/functions.php defines canViewAdminPanelEffective()');
    assertTrue(str_contains($functionsSrc, "require_once __DIR__ . '/api.php'"), 'includes/functions.php loads includes/api.php for auth endpoints');
}

$allowedStarts = ['CREATE', 'INSERT', 'UPDATE', 'DELETE', 'ALTER', 'DROP', 'SET', 'PREPARE', 'EXECUTE', 'DEALLOCATE'];
$badStarts = [];
foreach ($allStmts as $stmt) {
    $first = strtoupper(strtok(ltrim($stmt), " \t\r\n(") ?: '');
    if (!in_array($first, $allowedStarts, true)) {
        $badStarts[] = substr(ltrim($stmt), 0, 40);
    }
}
assertSame([], $badStarts, 'every statement in schema.sql and all sql/migration_*.sql starts with a SQL keyword');
