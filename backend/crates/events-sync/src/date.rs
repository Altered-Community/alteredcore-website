use std::cmp::Ordering;

use chrono::{
    DateTime, Datelike, Duration, FixedOffset, LocalResult, NaiveDate, NaiveDateTime, NaiveTime,
    TimeZone, Timelike, Utc,
};
use chrono_tz::Tz;

/// Check whether a date string contains a `T\d{2}:\d{2}` time component.
#[must_use]
pub fn has_time_component(date_str: &str) -> bool {
    let bytes = date_str.as_bytes();
    if bytes.len() < 6 {
        return false;
    }
    for w in bytes.windows(6) {
        if w[0] == b'T'
            && w[1].is_ascii_digit()
            && w[2].is_ascii_digit()
            && w[3] == b':'
            && w[4].is_ascii_digit()
            && w[5].is_ascii_digit()
        {
            return true;
        }
    }
    false
}

/// Strictly parse an exact `YYYY-MM-DD` calendar date.
///
/// Rejects malformed shapes (like `2026-1-5`) and nonexistent calendar dates (`2026-02-30`).
#[must_use]
pub fn parse_strict_iso_date(value: &str) -> Option<NaiveDate> {
    let trimmed = value.trim();
    let bytes = trimmed.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !bytes[0..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || !bytes[8..10].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").ok()
}

/// Strip a trailing timezone offset (`Z`, `z`, `+HH:MM`, `-HH:MM`, `+HHMM`, `-HHMM`) from a string.
#[must_use]
pub fn strip_trailing_offset(input: &str) -> (&str, Option<&str>) {
    let s = input.trim();
    if let Some(prefix) = s.strip_suffix('Z').or_else(|| s.strip_suffix('z')) {
        return (prefix, Some(&s[prefix.len()..]));
    }
    let bytes = s.as_bytes();
    if bytes.len() >= 6 {
        let off = &bytes[bytes.len() - 6..];
        if (off[0] == b'+' || off[0] == b'-')
            && off[1].is_ascii_digit()
            && off[2].is_ascii_digit()
            && off[3] == b':'
            && off[4].is_ascii_digit()
            && off[5].is_ascii_digit()
        {
            let split = bytes.len() - 6;
            return (&s[..split], Some(&s[split..]));
        }
    }
    if bytes.len() >= 5 {
        let off = &bytes[bytes.len() - 5..];
        if (off[0] == b'+' || off[0] == b'-')
            && off[1].is_ascii_digit()
            && off[2].is_ascii_digit()
            && off[3].is_ascii_digit()
            && off[4].is_ascii_digit()
        {
            let split = bytes.len() - 5;
            return (&s[..split], Some(&s[split..]));
        }
    }
    (s, None)
}

/// Parse an ISO offset token (`Z`, `+HH:MM`, `-HHMM`, etc.) into a [`FixedOffset`].
#[must_use]
pub fn parse_fixed_offset(offset_str: &str) -> Option<FixedOffset> {
    if offset_str.eq_ignore_ascii_case("Z") {
        return FixedOffset::east_opt(0);
    }
    let bytes = offset_str.as_bytes();
    let sign = match *bytes.first()? {
        b'+' => 1_i32,
        b'-' => -1_i32,
        _ => return None,
    };
    let (h_str, m_str) = match bytes.len() {
        6 if bytes[3] == b':' => (&offset_str[1..3], &offset_str[4..6]),
        5 => (&offset_str[1..3], &offset_str[3..5]),
        _ => return None,
    };
    let hours: i32 = h_str.parse().ok()?;
    let mins: i32 = m_str.parse().ok()?;
    if hours > 23 || mins > 59 {
        return None;
    }
    FixedOffset::east_opt(sign * (hours * 3600 + mins * 60))
}

/// Parse a naive ISO date or datetime string into a [`NaiveDateTime`].
///
/// Accepts `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM`, `YYYY-MM-DDTHH:MM:SS`, fractional seconds,
/// and space-separated variants. Date-only strings default to `00:00:00`.
#[must_use]
pub fn parse_naive_datetime_lenient(input: &str) -> Option<NaiveDateTime> {
    let s = input.trim();
    if s.is_empty() {
        return None;
    }

    if let Some(d) = parse_strict_iso_date(s) {
        return Some(d.and_time(NaiveTime::MIN));
    }

    const FORMATS: &[&str] = &[
        "%Y-%m-%dT%H:%M:%S%.f",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%d %H:%M:%S%.f",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
    ];

    for fmt in FORMATS {
        if let Ok(dt) = NaiveDateTime::parse_from_str(s, fmt) {
            return Some(dt);
        }
    }
    None
}

/// Resolve a naive local datetime in `tz` to a UTC [`DateTime<Utc>`].
///
/// Handles DST fall-back ambiguity by selecting the earliest occurrence and DST
/// spring-forward nonexistent wall-clock gaps by advancing by 1 hour (matching PHP `DateTime`).
#[must_use]
pub fn resolve_local_datetime(tz: Tz, naive: NaiveDateTime) -> DateTime<Utc> {
    match tz.from_local_datetime(&naive) {
        LocalResult::Single(dt) => dt.with_timezone(&Utc),
        LocalResult::Ambiguous(earliest, _) => earliest.with_timezone(&Utc),
        LocalResult::None => {
            for minutes in [60_i64, 30, 90, 120, 180] {
                let shifted = naive + Duration::minutes(minutes);
                match tz.from_local_datetime(&shifted) {
                    LocalResult::Single(dt) => return dt.with_timezone(&Utc),
                    LocalResult::Ambiguous(earliest, _) => return earliest.with_timezone(&Utc),
                    LocalResult::None => continue,
                }
            }
            Utc.from_utc_datetime(&naive)
        }
    }
}

/// Convert a physical tournament date string to a UTC ISO-8601 instant (`YYYY-MM-DDTHH:MM:SSZ`).
///
/// Mirrors PHP `rePhysStartInstantIso`: ATT stores local venue time labeled with an incorrect
/// `+00:00` offset; we strip that offset, interpret the naive wall-clock time in the venue's
/// IANA timezone `tz`, and convert to a true UTC instant.
#[must_use]
pub fn phys_start_instant_iso(date_str: Option<&str>, tz: Tz) -> Option<String> {
    let raw = date_str?.trim();
    if raw.is_empty() {
        return None;
    }
    let (naive_str, _) = strip_trailing_offset(raw);
    let naive = parse_naive_datetime_lenient(naive_str)?;
    let utc = resolve_local_datetime(tz, naive);
    Some(utc.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

/// Convert a BGA start datetime string to a UTC ISO-8601 instant (`YYYY-MM-DDTHH:MM:SSZ`).
///
/// Mirrors PHP `reBgaStartInstantIso`:
/// - Explicit offset (`Z` or `[+-]HH:?MM`): respects the offset and converts to UTC.
/// - Date-only (`YYYY-MM-DD`): interprets as `12:00:00` in `source_tz` and converts to UTC.
/// - Naive datetime: interprets in `source_tz` and converts to UTC.
#[must_use]
pub fn bga_start_instant_iso(datetime: Option<&str>, source_tz: Tz) -> Option<String> {
    let raw = datetime?.trim();
    if raw.is_empty() {
        return None;
    }

    let (base, offset_opt) = strip_trailing_offset(raw);
    if let Some(offset_str) = offset_opt {
        let offset = parse_fixed_offset(offset_str)?;
        let naive = parse_naive_datetime_lenient(base)?;
        let fixed = offset.from_local_datetime(&naive).single()?;
        let utc = fixed.with_timezone(&Utc);
        return Some(utc.format("%Y-%m-%dT%H:%M:%SZ").to_string());
    }

    if let Some(date) = parse_strict_iso_date(raw) {
        let noon = NaiveTime::from_hms_opt(12, 0, 0)?;
        let utc = resolve_local_datetime(source_tz, date.and_time(noon));
        return Some(utc.format("%Y-%m-%dT%H:%M:%SZ").to_string());
    }

    let naive = parse_naive_datetime_lenient(raw)?;
    let utc = resolve_local_datetime(source_tz, naive);
    Some(utc.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

/// Format an ISO tournament date string for display in `'fr'`, `'en'`, `'de'`, `'es'`, or `'it'`.
///
/// Mirrors PHP `reFormatDate` including PFB-012: always preserves the source literal date/time
/// without shifting into the server's local timezone, and only renders time when the source
/// string contains a `T\d{2}:\d{2}` component. Returns `date_str` unchanged if unparseable.
#[must_use]
pub fn format_date(date_str: &str, lang: &str) -> String {
    let trimmed = date_str.trim();
    let (base, offset_opt) = strip_trailing_offset(trimmed);
    if let Some(offset_str) = offset_opt
        && parse_fixed_offset(offset_str).is_none()
    {
        return date_str.to_string();
    }
    let Some(naive) = parse_naive_datetime_lenient(base) else {
        return date_str.to_string();
    };

    let has_time = has_time_component(date_str);
    let day = naive.day();
    let month_idx = (naive.month() as usize).saturating_sub(1);
    let year = naive.year();
    let hour = naive.hour();
    let minute = naive.minute();
    let time_24 = format!("{hour:02}:{minute:02}");

    match lang {
        "fr" => {
            const MONTHS: [&str; 12] = [
                "janvier",
                "février",
                "mars",
                "avril",
                "mai",
                "juin",
                "juillet",
                "août",
                "septembre",
                "octobre",
                "novembre",
                "décembre",
            ];
            let label = format!("{day} {} {year}", MONTHS[month_idx]);
            if has_time {
                format!("{label} à {time_24}")
            } else {
                label
            }
        }
        "de" => {
            const MONTHS: [&str; 12] = [
                "Januar",
                "Februar",
                "März",
                "April",
                "Mai",
                "Juni",
                "Juli",
                "August",
                "September",
                "Oktober",
                "November",
                "Dezember",
            ];
            let label = format!("{day}. {} {year}", MONTHS[month_idx]);
            if has_time {
                format!("{label} um {time_24} Uhr")
            } else {
                label
            }
        }
        "es" => {
            const MONTHS: [&str; 12] = [
                "enero",
                "febrero",
                "marzo",
                "abril",
                "mayo",
                "junio",
                "julio",
                "agosto",
                "septiembre",
                "octubre",
                "noviembre",
                "diciembre",
            ];
            let label = format!("{day} de {} de {year}", MONTHS[month_idx]);
            if has_time {
                format!("{label} a las {time_24}")
            } else {
                label
            }
        }
        "it" => {
            const MONTHS: [&str; 12] = [
                "gennaio",
                "febbraio",
                "marzo",
                "aprile",
                "maggio",
                "giugno",
                "luglio",
                "agosto",
                "settembre",
                "ottobre",
                "novembre",
                "dicembre",
            ];
            let label = format!("{day} {} {year}", MONTHS[month_idx]);
            if has_time {
                format!("{label} alle {time_24}")
            } else {
                label
            }
        }
        _ => {
            const MONTHS: [&str; 12] = [
                "January",
                "February",
                "March",
                "April",
                "May",
                "June",
                "July",
                "August",
                "September",
                "October",
                "November",
                "December",
            ];
            let label = format!("{} {day}, {year}", MONTHS[month_idx]);
            if has_time {
                let (hour12, meridiem) = match hour {
                    0 => (12, "AM"),
                    1..=11 => (hour, "AM"),
                    12 => (12, "PM"),
                    _ => (hour - 12, "PM"),
                };
                format!("{label} at {hour12}:{minute:02} {meridiem}")
            } else {
                label
            }
        }
    }
}

/// Format an ATT tournament format code for display (mirrors PHP `reFormatTournamentFormat`).
#[must_use]
pub fn format_tournament_format(format: &str, lang: &str) -> String {
    match (lang, format) {
        ("fr", "constructed_standard") => "Standard Construit".to_string(),
        ("fr", "constructed_nuc") => "Standard No Unique".to_string(),
        ("fr", "draft") => "Draft".to_string(),
        ("fr", "sealed") => "Scellé".to_string(),
        (_, "constructed_standard") => "Standard Constructed".to_string(),
        (_, "constructed_nuc") => "Standard No Unique".to_string(),
        (_, "draft") => "Draft".to_string(),
        (_, "sealed") => "Sealed".to_string(),
        _ => {
            let spaced = format.replace('_', " ");
            ucwords(&spaced)
        }
    }
}

/// ASCII word-title helper matching PHP `ucwords(str_replace('_', ' ', $format))`.
fn ucwords(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_sep = true;
    for ch in input.chars() {
        if prev_sep && ch.is_ascii_lowercase() {
            out.push(ch.to_ascii_uppercase());
            prev_sep = false;
        } else {
            out.push(ch);
            prev_sep = matches!(ch, ' ' | '\t' | '\r' | '\n' | '\x0b' | '\x0c');
        }
    }
    out
}

/// Case-insensitive natural ordering (matching PHP `SORT_NATURAL | SORT_FLAG_CASE`).
#[must_use]
pub fn natural_cmp_case_insensitive(a: &str, b: &str) -> Ordering {
    let a_bytes = a.as_bytes();
    let b_bytes = b.as_bytes();
    let mut ia = 0;
    let mut ib = 0;

    while ia < a_bytes.len() && ib < b_bytes.len() {
        let a_dig = a_bytes[ia].is_ascii_digit();
        let b_dig = b_bytes[ib].is_ascii_digit();

        if a_dig && b_dig {
            let start_a = ia;
            while ia < a_bytes.len() && a_bytes[ia].is_ascii_digit() {
                ia += 1;
            }
            let start_b = ib;
            while ib < b_bytes.len() && b_bytes[ib].is_ascii_digit() {
                ib += 1;
            }
            let run_a = &a[start_a..ia];
            let run_b = &b[start_b..ib];

            let trim_a = run_a.trim_start_matches('0');
            let trim_b = run_b.trim_start_matches('0');
            let ord = trim_a
                .len()
                .cmp(&trim_b.len())
                .then_with(|| trim_a.cmp(trim_b))
                .then_with(|| run_a.len().cmp(&run_b.len()));
            if ord != Ordering::Equal {
                return ord;
            }
        } else {
            let ca = a_bytes[ia].to_ascii_lowercase();
            let cb = b_bytes[ib].to_ascii_lowercase();
            if ca != cb {
                return ca.cmp(&cb);
            }
            ia += 1;
            ib += 1;
        }
    }

    a_bytes.len().cmp(&b_bytes.len())
}

/// RFC 3986 percent-encoding matching PHP `rawurlencode`.
#[must_use]
pub fn rawurlencode(input: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }
    out
}
