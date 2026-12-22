<?php
// Deployment guardrails: backup first, maintenance until the migrations are done, no password in the job logs.

$rootDir   = dirname(__DIR__);
$deploySrc = str_replace("\r\n", "\n", (string)file_get_contents($rootDir . '/.github/workflows/deploy.yml'));

$steps = [
    'backup'      => strpos($deploySrc, 'name: Back up files and database'),
    'maintenance' => strpos($deploySrc, 'mput -O $RP .deploy-maintenance config.php'),
    'transfer'    => strpos($deploySrc, 'for line in "${MIRROR_LINES[@]}"; do echo "$line"; done'),
    'migrations'  => strpos($deploySrc, '}} sql/bootstrap.php'),
    'reopen'      => strpos($deploySrc, "sql/bootstrap.php\n            rm -f .deploy-maintenance"),
];
assertTrue(!in_array(false, $steps, true), 'deploy.yml has a backup, maintenance, transfer, migrations and reopening step');
$sorted = $steps;
asort($sorted);
assertSame(array_keys($steps), array_keys($sorted), 'deploy.yml runs these steps in this order');
assertTrue(str_contains($deploySrc, 'set -e # une commande en échec'), 'a failed migration leaves the site in maintenance');

$configSrc = (string)file_get_contents($rootDir . '/config.php');
$gate      = strpos($configSrc, "is_file(__DIR__ . '/.deploy-maintenance')");
assertTrue($gate !== false && $gate < strpos($configSrc, 'require_once'), 'config.php answers 503 before loading anything else');
assertTrue(str_contains($configSrc, "PHP_SAPI !== 'cli' && is_file"), 'migrations run during maintenance');

$bootstrapSrc = (string)file_get_contents($rootDir . '/sql/bootstrap.php');
assertTrue(
    strpos($bootstrapSrc, '!stream_isatty(STDERR)') !== false
        && strpos($bootstrapSrc, '!stream_isatty(STDERR)') < strpos($bootstrapSrc, 'random_bytes(15)'),
    'bootstrap.php never generates a password when its output is not a terminal'
);
assertTrue(str_contains((string)file_get_contents($rootDir . '/.htaccess'), '\.deploy-backups'), '.htaccess denies direct access to .deploy-backups/');
