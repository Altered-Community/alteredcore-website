<?php
// Unified plain-PHP test runner (no phpunit). Usage:
//   php tests/run.php                  Run core + all feature/frontend suites
//   php tests/run.php --suite=tests    Run a single suite (relative path)

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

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
if (glob($root . DIRECTORY_SEPARATOR . 'frontend' . DIRECTORY_SEPARATOR . 'tests' . DIRECTORY_SEPARATOR . '*Test.php')) {
    $suites[] = 'frontend/tests';
}
foreach (glob($root . DIRECTORY_SEPARATOR . '{features,frontend}' . DIRECTORY_SEPARATOR . '*' . DIRECTORY_SEPARATOR . 'tests', GLOB_BRACE) ?: [] as $dir) {
    if (glob($dir . DIRECTORY_SEPARATOR . '*Test.php')) {
        $suites[] = str_replace('\\', '/', substr($dir, strlen($root) + 1));
    }
}
sort($suites);
// Keep core `tests` first, then alphabetical feature/frontend suites.
$suites = array_values(array_unique(array_merge(['tests'], $suites)));

$requiredExtensions = ['openssl', 'mbstring', 'intl'];
$missingExtensions  = array_values(array_filter(
    $requiredExtensions,
    static fn(string $ext): bool => !extension_loaded($ext)
));
if ($missingExtensions !== []) {
    $loadedIniLabel = php_ini_loaded_file();
    $loadedIniLabel = (is_string($loadedIniLabel) && $loadedIniLabel !== '') ? $loadedIniLabel : '(none)';
    fwrite(STDERR, "[tests/run.php] Missing required PHP extension(s): " . implode(', ', $missingExtensions) . "\n");
    fwrite(STDERR, "  PHP binary : " . PHP_BINARY . "\n");
    fwrite(STDERR, "  Loaded ini : " . $loadedIniLabel . "\n");
    if (PHP_OS_FAMILY === 'Windows') {
        $winExtDir = dirname(PHP_BINARY) . DIRECTORY_SEPARATOR . 'ext';
        $extArg    = is_dir($winExtDir) ? $winExtDir : 'ext';
        $dFlags    = implode(' ', array_map(static fn(string $e): string => "-d extension={$e}", $requiredExtensions));
        fwrite(STDERR, "  Fix (Windows): enable them in php.ini, or run:\n");
        fwrite(STDERR, "    php -d extension_dir=\"{$extArg}\" {$dFlags} tests/run.php\n");
    } else {
        fwrite(STDERR, "  Fix: install/enable php-openssl, php-mbstring, and php-intl (e.g. via php.ini or -d extension=...).\n");
    }
    exit(1);
}

if (PHP_OS_FAMILY === 'Windows') {
    $opensslConf = getenv('OPENSSL_CONF');
    if ($opensslConf === false || trim($opensslConf) === '') {
        $candidateConf = dirname(PHP_BINARY) . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf';
        if (is_file($candidateConf)) {
            putenv('OPENSSL_CONF=' . $candidateConf);
        } else {
            fwrite(STDERR, "[tests/run.php] WARNING: OPENSSL_CONF is not set; openssl_pkey_new() tests may fail on Windows.\n");
        }
    }
}

$loadedIni = php_ini_loaded_file();
$baseArgs  = [];
if (is_string($loadedIni) && $loadedIni !== '') {
    $baseArgs[] = '-c';
    $baseArgs[] = $loadedIni;
}

// Detect extensions loaded dynamically via parent `-d extension=...` flags so child
// processes inherit them without emitting duplicate-module warnings when using php.ini.
$extArgs   = [];
$probeCode = "echo ini_get('extension_dir') . PHP_EOL . implode(',', get_loaded_extensions(false));";
$probeArgs = array_merge([PHP_BINARY], $baseArgs, ['-r', $probeCode]);
$probeOut  = '';
$probeRc   = 1;
if (function_exists('proc_open')) {
    $pipes = [];
    $proc  = @proc_open($probeArgs, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
    if (is_resource($proc)) {
        fclose($pipes[0]);
        $probeOut = (string)stream_get_contents($pipes[1]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        $probeRc = proc_close($proc);
    }
}
if ($probeRc === 0 && $probeOut !== '') {
    $probeLines = preg_split('/\r?\n/', trim($probeOut)) ?: [];
    $baseExtDir = trim((string)($probeLines[0] ?? ''));
    $baseRaw    = trim((string)($probeLines[1] ?? ''));
    $baseExts   = $baseRaw !== ''
        ? array_fill_keys(array_map('strtolower', explode(',', $baseRaw)), true)
        : [];
    $zendExts   = array_fill_keys(array_map('strtolower', get_loaded_extensions(true)), true);
    $extraExts  = [];
    foreach (get_loaded_extensions(false) as $ext) {
        $key = strtolower($ext);
        if (!isset($baseExts[$key]) && !isset($zendExts[$key])) {
            $extraExts[] = $ext;
        }
    }
    $parentExtDir = ini_get('extension_dir');
    if (is_string($parentExtDir) && $parentExtDir !== '' && ($extraExts !== [] || ($baseExtDir !== '' && $parentExtDir !== $baseExtDir))) {
        $extArgs[] = '-d';
        $extArgs[] = 'extension_dir=' . $parentExtDir;
    }
    foreach ($extraExts as $ext) {
        $extArgs[] = '-d';
        $extArgs[] = 'extension=' . $ext;
    }
}

$tzArgs     = ['-d', 'date.timezone=' . date_default_timezone_get()];
$tmpIniPath = null;
// When launched without any php.ini / scanned ini dir but with `-d extension=...`
// (common on Windows CLI), synthesize a temporary php.ini so php_ini_loaded_file()
// is populated for grandchild subprocesses (e.g. SiteBffRegressionsTest.php).
if (
    $baseArgs === []
    && $extArgs !== []
    && (php_ini_scanned_files() === false || php_ini_scanned_files() === '')
) {
    $candidateIni = tempnam(sys_get_temp_dir(), 'ac-php-test-ini-');
    if (is_string($candidateIni)) {
        $iniLines = ['date.timezone = "' . addcslashes(date_default_timezone_get(), "\\\"") . '"'];
        $parentExtDir = ini_get('extension_dir');
        if (is_string($parentExtDir) && $parentExtDir !== '') {
            $iniLines[] = 'extension_dir = "' . addcslashes($parentExtDir, "\\\"") . '"';
        }
        foreach ($extraExts as $ext) {
            $iniLines[] = 'extension = "' . addcslashes($ext, "\\\"") . '"';
        }
        if (file_put_contents($candidateIni, implode(PHP_EOL, $iniLines) . PHP_EOL) !== false) {
            $tmpIniPath = $candidateIni;
            register_shutdown_function(static function () use ($tmpIniPath): void {
                if (is_file($tmpIniPath)) {
                    @unlink($tmpIniPath);
                }
            });
            $baseArgs = ['-c', $tmpIniPath];
            $extArgs  = [];
        } else {
            @unlink($candidateIni);
        }
    }
}

$failed = 0;
foreach ($suites as $rel) {
    echo "=== {$rel} ===\n";
    $childArgs = array_merge([PHP_BINARY], $baseArgs, $extArgs, $tzArgs, [__FILE__, '--suite=' . $rel]);
    $rc = 1;
    if (function_exists('proc_open')) {
        $pipes = [];
        $proc  = proc_open($childArgs, [0 => STDIN, 1 => STDOUT, 2 => STDERR], $pipes);
        if (is_resource($proc)) {
            $rc = proc_close($proc);
        }
    } else {
        $cmd = implode(' ', array_map('escapeshellarg', $childArgs));
        passthru($cmd, $rc);
    }
    if ($rc !== 0) {
        $failed++;
    }
    echo "\n";
}

exit($failed > 0 ? 1 : 0);
