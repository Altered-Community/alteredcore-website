<?php
// Unified plain-PHP test runner (no phpunit). Usage:
//   php tests/run.php                  Run core + all feature/frontend suites
//   php tests/run.php --suite=tests    Run a single suite (relative path)

$root = dirname(__DIR__);

if (isset($argv[1]) && str_starts_with($argv[1], '--suite=')) {
    $rel = str_replace('\\', '/', trim(substr($argv[1], 8), '/'));
    $dir = $root . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel);
    if (!is_dir($dir)) {
        fwrite(STDERR, "Suite directory not found: {$rel}\n");
        exit(1);
    }
    require_once __DIR__ . '/assert.php';
    $bootstrap = $dir . DIRECTORY_SEPARATOR . 'bootstrap.php';
    if ($rel !== 'tests' && is_file($bootstrap)) {
        require_once $bootstrap;
    }
    $files = glob($dir . DIRECTORY_SEPARATOR . '*Test.php') ?: [];
    sort($files);
    foreach ($files as $file) {
        echo basename($file) . "\n";
        require $file;
    }
    $pass = (int)$GLOBALS['__core_pass'];
    $fail = (int)$GLOBALS['__core_fail'];
    echo "\n{$pass} passed, {$fail} failed\n";
    exit($fail > 0 ? 1 : 0);
}

$suites = ['tests'];
foreach (glob($root . DIRECTORY_SEPARATOR . '{features,frontend}' . DIRECTORY_SEPARATOR . '*' . DIRECTORY_SEPARATOR . 'tests', GLOB_BRACE) ?: [] as $dir) {
    if (glob($dir . DIRECTORY_SEPARATOR . '*Test.php')) {
        $suites[] = str_replace('\\', '/', substr($dir, strlen($root) + 1));
    }
}
sort($suites);
// Keep core `tests` first, then alphabetical feature/frontend suites.
$suites = array_values(array_unique(array_merge(['tests'], $suites)));

$loadedIni = php_ini_loaded_file();
$iniFlag   = is_string($loadedIni) && $loadedIni !== '' ? (' -c ' . escapeshellarg($loadedIni)) : '';
$tzFlag    = ' -d ' . escapeshellarg('date.timezone=' . date_default_timezone_get());

$failed = 0;
foreach ($suites as $rel) {
    echo "=== {$rel} ===\n";
    $cmd = escapeshellarg(PHP_BINARY) . $iniFlag . $tzFlag . ' ' . escapeshellarg(__FILE__) . ' --suite=' . escapeshellarg($rel);
    passthru($cmd, $rc);
    if ($rc !== 0) {
        $failed++;
    }
    echo "\n";
}

exit($failed > 0 ? 1 : 0);
