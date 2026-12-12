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

        // Strip `--` line comments outside quotes (MySQL requires whitespace or EOF after `--`,
        // preserving arithmetic expressions like `SELECT 1--2`).
        if (
            $ch === '-'
            && $i + 1 < $len
            && $sql[$i + 1] === '-'
            && ($i + 2 >= $len || $sql[$i + 2] === ' ' || $sql[$i + 2] === "\t" || $sql[$i + 2] === "\r" || $sql[$i + 2] === "\n")
        ) {
            $nl = strpos($sql, "\n", $i + 2);
            if ($nl === false) {
                break;
            }
            $i = $nl;
            $buf .= "\n";
            continue;
        }

        // Skip `/* ... */` block comments outside quotes (while preserving MySQL `/*!...*/` executable comments).
        if ($ch === '/' && $i + 1 < $len && $sql[$i + 1] === '*') {
            $isExec = ($i + 2 < $len && $sql[$i + 2] === '!');
            $end = strpos($sql, '*/', $i + 2);
            if ($end === false) {
                if ($isExec) {
                    $buf .= substr($sql, $i);
                }
                break;
            }
            if ($isExec) {
                $buf .= substr($sql, $i, ($end + 2) - $i);
            } else {
                $buf .= ' ';
            }
            $i = $end + 1;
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
