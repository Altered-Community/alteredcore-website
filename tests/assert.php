<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

// Minimal assertion harness (no phpunit). Tracks a global pass/fail tally.

$GLOBALS['__core_pass'] = 0;
$GLOBALS['__core_fail'] = 0;

function assertTrue($value, string $msg): void
{
    $ok = $value === true;
    $GLOBALS[$ok ? '__core_pass' : '__core_fail']++;
    echo ($ok ? '  ok   - ' : '  FAIL - ') . $msg
        . ($ok ? '' : ' (expected true, got ' . var_export($value, true) . ')')
        . "\n";
}

function assertSame($expected, $actual, string $msg): void
{
    $ok = $expected === $actual;
    $GLOBALS[$ok ? '__core_pass' : '__core_fail']++;
    echo ($ok ? '  ok   - ' : '  FAIL - ') . $msg
        . ($ok ? '' : ' (expected ' . var_export($expected, true) . ', got ' . var_export($actual, true) . ')')
        . "\n";
}

function assertThrows(callable $fn, string $exceptionClass, string $msg): void
{
    try {
        $fn();
        $GLOBALS['__core_fail']++;
        echo '  FAIL - ' . $msg . " (no exception thrown)\n";
    } catch (\Throwable $e) {
        $ok = $e instanceof $exceptionClass;
        $GLOBALS[$ok ? '__core_pass' : '__core_fail']++;
        echo ($ok ? '  ok   - ' : '  FAIL - ') . $msg . ' (got ' . get_class($e) . ")\n";
    }
}
