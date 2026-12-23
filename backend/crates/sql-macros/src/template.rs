/// Replaces each `{name}` in order: a value may hold the slot of a later part.
pub fn render<'a>(template: &str, parts: impl Iterator<Item = (String, &'a str)>) -> String {
    parts.fold(template.to_string(), |sql, (name, value)| sql.replace(&format!("{{{name}}}"), value))
}

/// `{news}` → `` `news` ``, the table without prefix. Same rule as `stack_tools::rewrite_table_placeholders`.
pub fn strip_table_braces(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len());
    let mut rest = sql;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let name_len = after.bytes().take_while(|b| b.is_ascii_lowercase() || *b == b'_').count();
        if name_len > 0 && after[name_len..].starts_with('}') {
            out.push('`');
            out.push_str(&after[..name_len]);
            out.push('`');
            rest = &after[name_len + 1..];
        } else {
            out.push('{');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// The number of `?` outside quotes.
pub fn count_placeholders(sql: &str) -> usize {
    let mut quote = None;
    let mut count = 0;
    let mut chars = sql.chars();
    while let Some(c) = chars.next() {
        match quote {
            Some(_) if c == '\\' => {
                chars.next();
            }
            Some(q) if c == q => quote = None,
            Some(_) => {}
            None if matches!(c, '\'' | '"' | '`') => quote = Some(c),
            None if c == '?' => count += 1,
            None => {}
        }
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_only_table_placeholders() {
        assert_eq!(strip_table_braces("SELECT * FROM {user_groups} g"), "SELECT * FROM `user_groups` g");
        assert_eq!(strip_table_braces("SELECT '{NOT_A_TABLE}', '{}' FROM {news}"), "SELECT '{NOT_A_TABLE}', '{}' FROM `news`");
        assert_eq!(strip_table_braces("SELECT 'é{' FROM {news}"), "SELECT 'é{' FROM `news`");
    }

    #[test]
    fn renders_parts_nested_in_earlier_ones() {
        let parts = [("filter".to_string(), " WHERE id IN ({ids})"), ("ids".to_string(), "?")];
        assert_eq!(render("SELECT 1 FROM {news}{filter}", parts.into_iter()), "SELECT 1 FROM {news} WHERE id IN (?)");
    }

    #[test]
    fn counts_placeholders_outside_quotes() {
        assert_eq!(count_placeholders(r"SELECT '?', `a?`, 'it\'s ?', ? FROM t WHERE x = ?"), 2);
        assert_eq!(count_placeholders("SELECT 'it''s ?' , ?"), 1);
    }
}
