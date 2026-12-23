/// Split a SQL script into individual statements, matching `sql/split.php` semantics:
///
/// - Respects single-quoted `'...'`, double-quoted `"..."`, and backtick `` `...` `` sections.
/// - Handles backslash escapes inside `'` and `"` strings (but NOT inside backticks) and doubled
///   quote escapes (`''`, `""`, `` `` ``) in all three quote styles.
/// - Strips `--` line comments outside quotes ONLY when `--` is followed by whitespace
///   (` `, `\t`, `\r`, `\n`) or EOF (so `SELECT 1--2` is preserved).
/// - Strips `/* ... */` block comments outside quotes while preserving MySQL executable
///   comments (`/*!...*/`).
/// - Returns only non-empty trimmed statements, preserving valid UTF-8 characters.
pub fn split_sql_statements(sql: &str) -> Vec<String> {
    let bytes = sql.as_bytes();
    let len = bytes.len();
    let mut statements = Vec::new();
    let mut buf = String::new();
    let mut quote: Option<u8> = None;
    let mut i = 0;

    while i < len {
        let ch = bytes[i];

        if let Some(q) = quote {
            let ch_char = sql[i..].chars().next().expect("valid utf8 boundary");
            let ch_len = ch_char.len_utf8();
            buf.push(ch_char);

            if q != b'`' && ch == b'\\' && i + 1 < len {
                let next_char = sql[i + 1..].chars().next().expect("valid utf8 boundary");
                buf.push(next_char);
                i += 1 + next_char.len_utf8();
                continue;
            }
            if ch == q {
                if i + 1 < len && bytes[i + 1] == q {
                    buf.push(q as char);
                    i += 2;
                    continue;
                }
                quote = None;
            }
            i += ch_len;
            continue;
        }

        if ch == b'\'' || ch == b'"' || ch == b'`' {
            quote = Some(ch);
            buf.push(ch as char);
            i += 1;
            continue;
        }

        // `--` line comment outside quotes (must be followed by space/tab/CR/LF or EOF).
        if ch == b'-'
            && i + 1 < len
            && bytes[i + 1] == b'-'
            && (i + 2 >= len || matches!(bytes[i + 2], b' ' | b'\t' | b'\r' | b'\n'))
        {
            if let Some(rel_nl) = sql[i + 2..].find('\n') {
                i = i + 2 + rel_nl + 1;
                buf.push('\n');
                continue;
            }
            break;
        }

        // `/* ... */` block comment outside quotes; preserve MySQL `/*!...*/` executable comments.
        if ch == b'/' && i + 1 < len && bytes[i + 1] == b'*' {
            let is_executable = i + 2 < len && bytes[i + 2] == b'!';
            if let Some(rel_end) = sql[i + 2..].find("*/") {
                let end_idx = i + 2 + rel_end + 2;
                if is_executable {
                    buf.push_str(&sql[i..end_idx]);
                } else {
                    buf.push(' ');
                }
                i = end_idx;
                continue;
            }
            if is_executable {
                buf.push_str(&sql[i..]);
            }
            break;
        }

        if ch == b';' {
            let trimmed = buf.trim();
            if !trimmed.is_empty() {
                statements.push(trimmed.to_string());
            }
            buf.clear();
            i += 1;
            continue;
        }

        let ch_char = sql[i..].chars().next().expect("valid utf8 boundary");
        buf.push(ch_char);
        i += ch_char.len_utf8();
    }

    let trimmed = buf.trim();
    if !trimmed.is_empty() {
        statements.push(trimmed.to_string());
    }
    statements
}
