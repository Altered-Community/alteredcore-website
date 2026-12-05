<?php
/**
 * Splits a SQL script into individual statements, ignoring semicolons and `--`
 * line comments that appear inside quoted string literals or identifiers.
 *
 * @return string[]
 */
function sqlSplitStatements(string $sql): array {
    $statements = [];
    $buf        = '';
    $len        = strlen($sql);
    $quote      = null; // "'" | '"' | '`' | null

    for ($i = 0; $i < $len; $i++) {
        $ch = $sql[$i];

        if ($quote !== null) {
            $buf .= $ch;
            if ($quote !== '`' && $ch === '\\' && $i + 1 < $len) {
                $buf .= $sql[++$i];
                continue;
            }
            if ($ch === $quote) {
                if ($i + 1 < $len && $sql[$i + 1] === $quote) {
                    $buf .= $sql[++$i];
                } else {
                    $quote = null;
                }
            }
            continue;
        }

        if ($ch === "'" || $ch === '"' || $ch === '`') {
            $quote = $ch;
            $buf .= $ch;
            continue;
        }

        // Strip `--` line comments outside quotes (mirrors previous /^\s*--.*$/m stripping).
        if ($ch === '-' && $i + 1 < $len && $sql[$i + 1] === '-') {
            $nl = strpos($sql, "\n", $i + 2);
            if ($nl === false) {
                break;
            }
            $i = $nl;
            $buf .= "\n";
            continue;
        }

        if ($ch === ';') {
            $trimmed = trim($buf);
            if ($trimmed !== '') {
                $statements[] = $trimmed;
            }
            $buf = '';
            continue;
        }

        $buf .= $ch;
    }

    $trimmed = trim($buf);
    if ($trimmed !== '') {
        $statements[] = $trimmed;
    }

    return $statements;
}
