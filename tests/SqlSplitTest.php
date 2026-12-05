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

// 4. Real SQL schema and migration files split cleanly
$schemaStmts = sqlSplitStatements((string)file_get_contents($root . '/sql/schema.sql'));
$migStmts    = sqlSplitStatements((string)file_get_contents($root . '/sql/migration_011_feature_tables.sql'));
$mig12Stmts  = sqlSplitStatements((string)file_get_contents($root . '/sql/migration_012_consolidate_feature_settings.sql'));
$mig13Stmts  = sqlSplitStatements((string)file_get_contents($root . '/sql/migration_013_hero_tier_list_nav.sql'));
$mig14Stmts  = sqlSplitStatements((string)file_get_contents($root . '/sql/migration_014_admin_feature_permissions.sql'));
$mig15Stmts  = sqlSplitStatements((string)file_get_contents($root . '/sql/migration_015_features_admin.sql'));

assertSame(true, count($schemaStmts) >= 40, 'schema.sql splits into all statements (' . count($schemaStmts) . ')');
assertSame(true, count($migStmts) >= 10, 'migration_011_feature_tables.sql splits into all statements (' . count($migStmts) . ')');
assertSame(3, count($mig12Stmts), 'migration_012_consolidate_feature_settings.sql splits into 3 INSERT statements');
assertSame(2, count($mig13Stmts), 'migration_013_hero_tier_list_nav.sql splits into 2 statements');
assertSame(1, count($mig14Stmts), 'migration_014_admin_feature_permissions.sql splits into 1 statement');
assertSame(3, count($mig15Stmts), 'migration_015_features_admin.sql splits into 3 statements (admin grant, plugins migration, legacy cleanup)');

$badStarts = [];
foreach (array_merge($schemaStmts, $migStmts, $mig12Stmts, $mig13Stmts, $mig14Stmts, $mig15Stmts) as $stmt) {
    $first = strtoupper(strtok(ltrim($stmt), " \t\r\n(") ?: '');
    if (!in_array($first, ['CREATE', 'INSERT', 'UPDATE', 'DELETE', 'ALTER', 'DROP', 'SET'], true)) {
        $badStarts[] = substr(ltrim($stmt), 0, 40);
    }
}
assertSame([], $badStarts, 'every statement in schema.sql and migrations 011..015 starts with a SQL keyword');
