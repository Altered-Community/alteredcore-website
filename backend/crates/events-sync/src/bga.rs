use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::str::FromStr;

use chrono::{DateTime, NaiveTime, Utc};
use chrono_tz::Tz;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value, json};
use url::Url;

use crate::cache::write_file_atomic;
use crate::date::{
    bga_start_instant_iso, has_time_component, natural_cmp_case_insensitive, parse_strict_iso_date,
};
use crate::error::{BgaAddError, BgaUploadError};
use crate::frontier::{
    FrontierSeason, frontier_color_for_bga_event, is_frontier_deck_format,
    strip_trailing_parenthetical,
};

/// Base URL for individual BoardGameArena tournaments.
pub const BGA_TOURNAMENT_BASE_URL: &str = "https://boardgamearena.com/tournament?id=";

/// Public BoardGameArena Altered tournament list URL.
pub const BGA_LIST_URL: &str = "https://boardgamearena.com/tournamentlist?gamecateg=3&game=1909";

/// Default IANA timezone for naive BGA scrape `start_datetime` values (CEST/CET).
pub const BGA_DATETIME_SOURCE_TZ: &str = "Europe/Paris";

/// Allowed statuses for legacy BGA payloads (`register`, `future`, `progress`).
pub const BGA_ALLOWED_STATUSES: &[&str] = &["register", "future", "progress"];

/// Default deck format options in the admin "add tournament" form.
pub const BGA_ADMIN_DECK_FORMATS: &[&str] = &[
    "Standard All Uniques",
    "Standard No Unique",
    "Singleton No Unique",
    "Sandbox",
];

/// Allowed pace options in the admin "add tournament" form.
pub const BGA_ADMIN_PACE_OPTIONS: &[&str] = &["Turn-Based", "Real-Time"];

/// Default maximum upload size for `bga-tournaments.json` (2 MiB, matching `admin/settings.php`).
pub const BGA_UPLOAD_MAX_BYTES: usize = 2 * 1024 * 1024;

/// Scraped fields that must be `null` or scalar during upload pre-write validation (PFB-003).
const SCRAPED_SCALAR_FIELDS: &[&str] = &[
    "name",
    "series",
    "game",
    "status",
    "tournament_format",
    "start_datetime",
    "game_duration",
    "game_pace",
    "deck_format",
    "deck_format_detail",
    "game_mode",
    "karma_required",
    "level_required",
    "category",
    "url",
    "start_timezone",
];

/// Normalized BGA tournament record covering both scraped and legacy JSON formats.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BgaTournament {
    pub id: i64,
    pub name: String,
    #[serde(default)]
    pub full_title: String,
    pub championship_name: String,
    pub game_name: String,
    pub status: String,
    pub status_label: String,
    pub format: String,
    pub registered: Option<i64>,
    pub max_players: Option<i64>,
    pub players_min_required: Option<i64>,
    pub players_per_match: Option<i64>,
    pub rounds: Option<i64>,
    pub round_limit_days: Option<i64>,
    pub registration_opened_at: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub start_datetime: Option<String>,
    pub end_datetime: Option<String>,
    #[serde(default)]
    pub start_has_time: bool,
    pub start_instant_iso: Option<String>,
    pub game_duration: Option<String>,
    pub game_pace: Option<String>,
    pub deck_format: Option<String>,
    pub deck_format_description: Option<String>,
    pub game_mode: Option<String>,
    pub rules_format: Option<String>,
    pub allow_undo: Option<bool>,
    pub karma_required: Option<String>,
    pub level_required: Option<String>,
    pub category: Option<String>,
    pub prestige: Option<i64>,
    pub progress: Option<f64>,
    #[serde(default)]
    pub is_official: bool,
    pub date_source: Option<String>,
    #[serde(default)]
    pub detail_enriched: bool,
    pub detail_source: Option<String>,
    pub url: String,
}

/// Public BGA event projection matching `api/state.php` and Angular `BgaEvent`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BgaEventView {
    pub id: i64,
    pub name: String,
    pub series: String,
    pub date: String,
    pub start_instant_iso: Option<String>,
    pub start_has_time: bool,
    pub format: String,
    pub deck_format: String,
    pub game_mode: String,
    pub game_pace: String,
    pub max_players: Option<i64>,
    pub allow_undo: Option<bool>,
    pub game_duration: Option<String>,
    pub progress: Option<f64>,
    pub status: String,
    pub url: String,
    #[serde(rename = "frontierColor")]
    pub frontier_color: Option<String>,
    pub source: String,
}

/// Raw extracted BGA payload metadata + raw tournament rows.
#[derive(Debug, Clone)]
pub struct BgaParsedPayload {
    pub exported_at: Option<String>,
    pub scraped: bool,
    pub source: Option<String>,
    pub tournaments: Vec<Value>,
}

/// Loaded and normalized BGA tournament dataset (mirrors `reLoadBgaTournamentsJson`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BgaLoadedData {
    pub exported_at: Option<String>,
    pub source: Option<String>,
    pub scraped: bool,
    pub tournaments: Vec<BgaTournament>,
    pub count: usize,
}

/// Unique sorted filter options extracted from upcoming BGA tournaments.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct BgaFilterOptions {
    pub formats: Vec<String>,
    pub decks: Vec<String>,
    pub paces: Vec<String>,
}

/// Validated BGA JSON upload prepared for atomic disk write.
#[derive(Debug, Clone)]
pub struct PreparedBgaDocument {
    pub document: Value,
    pub count: usize,
    pub scraped: bool,
}

/// Admin form input for adding one BGA tournament (`reBuildBgaScrapeRowFromInput`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BgaAdminAddInput {
    #[serde(default, deserialize_with = "de_flexible_string")]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub series: String,
    #[serde(default, alias = "startDate")]
    pub start_date: String,
    #[serde(default, alias = "startTime")]
    pub start_time: String,
    #[serde(default, alias = "tournamentFormat")]
    pub tournament_format: String,
    #[serde(default, alias = "deckFormat")]
    pub deck_format: String,
    #[serde(default, alias = "deckFormatDetail")]
    pub deck_format_detail: String,
    #[serde(default, alias = "gameMode")]
    pub game_mode: String,
    #[serde(default, alias = "gamePace")]
    pub game_pace: String,
    #[serde(default, alias = "gameDuration")]
    pub game_duration: String,
    #[serde(
        default,
        alias = "playersMax",
        deserialize_with = "de_flexible_string"
    )]
    pub players_max: String,
    #[serde(
        default,
        alias = "allowUndo",
        deserialize_with = "de_flexible_string"
    )]
    pub allow_undo: String,
    #[serde(default)]
    pub url: String,
}

/// Safely coerce a scalar JSON field (`String` / `Number`) to `String`; non-scalars/bools/null
/// return `default` (mirrors PHP `reScalarStr`, PFB-003).
#[must_use]
pub fn scalar_str(value: Option<&Value>, default: &str) -> String {
    match value {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => default.to_string(),
    }
}

/// Safely coerce a scalar JSON field (`String` / `Number`) to `Option<String>` (mirrors PHP `reNullableScalarStr`).
#[must_use]
pub fn nullable_scalar_str(value: Option<&Value>) -> Option<String> {
    match value {
        Some(Value::String(s)) => Some(s.clone()),
        Some(Value::Number(n)) => Some(n.to_string()),
        _ => None,
    }
}

/// Parse an integer from a JSON number or numeric string (mirrors PHP `is_numeric($v) ? (int)$v : null`).
#[must_use]
pub fn parse_numeric_i64(value: Option<&Value>) -> Option<i64> {
    match value {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return None;
            }
            trimmed
                .parse::<i64>()
                .ok()
                .or_else(|| trimmed.parse::<f64>().ok().filter(|f| f.is_finite()).map(|f| f as i64))
        }
        _ => None,
    }
}

/// Parse a float from a JSON number or numeric string.
#[must_use]
pub fn parse_numeric_f64(value: Option<&Value>) -> Option<f64> {
    match value {
        Some(Value::Number(n)) => n.as_f64().filter(|f| f.is_finite()),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()),
        _ => None,
    }
}

/// Return `url` if it is a safe `http(s)://` URL with a non-empty host and no whitespace/control/XSS chars,
/// otherwise return `fallback` (mirrors PHP `reSanitizeHttpUrl`, WPF-010).
#[must_use]
pub fn sanitize_http_url(value: Option<&Value>, fallback: &str) -> String {
    let Some(Value::String(raw)) = value else {
        return fallback.to_string();
    };
    sanitize_http_url_str(raw, fallback)
}

/// String variant of [`sanitize_http_url`].
#[must_use]
pub fn sanitize_http_url_str(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return fallback.to_string();
    }
    let lower = trimmed.to_ascii_lowercase();
    if !(lower.starts_with("http://") || lower.starts_with("https://")) {
        return fallback.to_string();
    }
    if trimmed
        .chars()
        .any(|c| c.is_whitespace() || (c as u32) <= 0x1f || matches!(c, '<' | '>' | '"' | '\''))
    {
        return fallback.to_string();
    }
    match Url::parse(trimmed) {
        Ok(parsed)
            if matches!(parsed.scheme(), "http" | "https")
                && parsed.host_str().is_some_and(|h| !h.is_empty()) =>
        {
            trimmed.to_string()
        }
        _ => fallback.to_string(),
    }
}

/// Parse `allow_undo` from scraped or legacy BGA JSON (mirrors PHP `reParseScrapedAllowUndo`, WPF-001).
#[must_use]
pub fn parse_scraped_allow_undo(value: Option<&Value>) -> Option<bool> {
    match value {
        Some(Value::Bool(b)) => Some(*b),
        Some(Value::Number(n)) => {
            if n.as_i64() == Some(1) {
                Some(true)
            } else if n.as_i64() == Some(0) {
                Some(false)
            } else {
                None
            }
        }
        Some(Value::String(s)) => match s.trim().to_ascii_lowercase().as_str() {
            "true" | "1" | "yes" => Some(true),
            "false" | "0" | "no" => Some(false),
            _ => None,
        },
        _ => None,
    }
}

/// Whether a JSON object row uses the manual BGA scrape schema (`reIsScrapedBgaRow`).
#[must_use]
pub fn is_scraped_bga_row(row: &Map<String, Value>) -> bool {
    ["series", "deck_format_detail", "players_registered", "tournament_format"]
        .iter()
        .any(|k| row.get(*k).is_some_and(|v| !v.is_null()))
}

/// Whether the full JSON object is a manual BGA scrape export (`reIsScrapedBgaPayload`).
#[must_use]
pub fn is_scraped_bga_payload(data: &Map<String, Value>) -> bool {
    let first = first_tournament_row(data);
    let has_scraped_at = !is_php_empty(data.get("scraped_at"));
    match first {
        Some(row) => is_scraped_bga_row(row) || has_scraped_at,
        None => has_scraped_at,
    }
}

/// Map a scraped BGA status label to internal status (`finished`, `register`, `progress`, `future`)
/// while preserving the original label (mirrors PHP `reMapScrapedBgaStatus`, PFB-013).
#[must_use]
pub fn map_scraped_bga_status(label: &str) -> (&'static str, String) {
    let lower = label.trim().to_lowercase();
    let status = if lower.contains("finish")
        || lower.contains("complet")
        || lower.contains("ended")
        || lower.contains("termin")
        || lower.contains("cancel")
        || lower.contains("annul")
    {
        "finished"
    } else if lower == "full"
        || lower.contains("registration")
        || lower.contains("inscription")
    {
        "register"
    } else if lower.contains("progress") || lower.contains("cours") {
        "progress"
    } else {
        "future"
    };
    (status, label.to_string())
}

/// Human-readable BGA status string in `'fr'`, `'en'`, `'de'`, `'es'`, or `'it'`
/// (mirrors PHP `reFormatBgaStatus`).
#[must_use]
pub fn format_bga_status(status: &str, lang: &str) -> String {
    let localized = match (lang, status) {
        ("fr", "register") => Some("Inscriptions ouvertes"),
        ("fr", "future") => Some("Planifié"),
        ("fr", "progress") => Some("En cours"),
        ("fr", "finished") => Some("Terminé"),
        ("fr", "all") => Some("Tous"),
        ("de", "register") => Some("Anmeldung offen"),
        ("de", "future") => Some("Geplant"),
        ("de", "progress") => Some("Läuft"),
        ("de", "finished") => Some("Beendet"),
        ("de", "all") => Some("Alle"),
        ("es", "register") => Some("Inscripción abierta"),
        ("es", "future") => Some("Planificado"),
        ("es", "progress") => Some("En curso"),
        ("es", "finished") => Some("Finalizado"),
        ("es", "all") => Some("Todos"),
        ("it", "register") => Some("Iscrizioni aperte"),
        ("it", "future") => Some("Pianificato"),
        ("it", "progress") => Some("In corso"),
        ("it", "finished") => Some("Terminato"),
        ("it", "all") => Some("Tutti"),
        (_, "register") => Some("Registration open"),
        (_, "future") => Some("Planned"),
        (_, "progress") => Some("In progress"),
        (_, "finished") => Some("Finished"),
        (_, "all") => Some("All"),
        _ => None,
    };

    if let Some(s) = localized {
        s.to_string()
    } else {
        let mut chars = status.chars();
        match chars.next() {
            Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
            None => String::new(),
        }
    }
}

/// Resolve the source IANA timezone for naive BGA datetimes
/// (mirrors PHP `reResolveBgaDatetimeSourceTz`, WPF-026#4).
///
/// Priority: `row.start_timezone` > `payload.datetime_timezone` > `payload.timezone` > `Europe/Paris`.
#[must_use]
pub fn resolve_bga_datetime_source_tz(
    payload: &Map<String, Value>,
    row: Option<&Map<String, Value>>,
) -> Tz {
    let candidates = [
        row.and_then(|r| r.get("start_timezone")).and_then(Value::as_str),
        payload.get("datetime_timezone").and_then(Value::as_str),
        payload.get("timezone").and_then(Value::as_str),
    ];

    for cand in candidates.into_iter().flatten() {
        let trimmed = cand.trim();
        if !trimmed.is_empty()
            && let Ok(tz) = Tz::from_str(trimmed)
        {
            return tz;
        }
    }

    chrono_tz::Europe::Paris
}

/// Infer a `YYYY-MM-DD` date from an 8-digit word-bounded `20YYYYMM` token in BGA text
/// (mirrors PHP `reInferBgaDateFromText`).
#[must_use]
pub fn infer_bga_date_from_text(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_' {
            let start = i;
            while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                i += 1;
            }
            let token = &text[start..i];
            if token.len() == 8
                && token.starts_with("20")
                && token.bytes().all(|b| b.is_ascii_digit())
            {
                let iso = format!("{}-{}-{}", &token[0..4], &token[4..6], &token[6..8]);
                if parse_strict_iso_date(&iso).is_some() {
                    return Some(iso);
                }
            }
        } else {
            i += 1;
        }
    }
    None
}

/// Resolve start/end dates and `date_source` for legacy BGA rows (mirrors PHP `reResolveBgaDates`).
#[must_use]
pub fn resolve_bga_dates(
    raw: &Map<String, Value>,
) -> (Option<String>, Option<String>, Option<String>) {
    let mut start = raw
        .get("base_date")
        .or_else(|| raw.get("start_date"))
        .and_then(|v| nullable_scalar_str(Some(v)))
        .filter(|s| !s.is_empty());

    if start.is_none()
        && let Some(Value::String(dt)) = raw.get("start_datetime")
        && !dt.is_empty()
    {
        let prefix: String = dt.chars().take(10).collect();
        if !prefix.is_empty() {
            start = Some(prefix);
        }
    }

    let end = raw
        .get("end_date")
        .and_then(|v| nullable_scalar_str(Some(v)))
        .filter(|s| !s.is_empty());

    let mut source = start.as_ref().map(|_| "api".to_string());

    if start.is_none() {
        let champ = scalar_str(raw.get("championship_name"), "");
        if let Some(inferred) = infer_bga_date_from_text(&champ) {
            start = Some(inferred);
            source = Some("inferred_name".to_string());
        }
    }
    if start.is_none() {
        let name = scalar_str(raw.get("name"), "");
        if let Some(inferred) = infer_bga_date_from_text(&name) {
            start = Some(inferred);
            source = Some("inferred_name".to_string());
        }
    }

    let final_source = nullable_scalar_str(raw.get("date_source"))
        .filter(|s| !s.is_empty())
        .or(source);

    (start, end, final_source)
}

/// Normalize one row from the manual BGA scrape JSON (mirrors PHP `reNormalizeScrapedBgaTournament`).
#[must_use]
pub fn normalize_scraped_bga_tournament(raw: &Map<String, Value>) -> BgaTournament {
    let id = parse_numeric_i64(raw.get("id")).unwrap_or(0);
    let start_datetime = nullable_scalar_str(raw.get("start_datetime"));
    let start_date = start_datetime
        .as_deref()
        .filter(|s| s.chars().count() >= 10)
        .map(|s| s.chars().take(10).collect::<String>());

    let status_raw = scalar_str(raw.get("status"), "future");
    let (status, status_label) = map_scraped_bga_status(&status_raw);
    let deck_format = nullable_scalar_str(raw.get("deck_format"));
    let deck_detail = nullable_scalar_str(raw.get("deck_format_detail"));
    let rules_format = match (&deck_format, &deck_detail) {
        (Some(df), Some(dd)) if !df.is_empty() && !dd.is_empty() => Some(format!("{df} — {dd}")),
        _ => deck_format.clone(),
    };

    let fallback_url = format!("{BGA_TOURNAMENT_BASE_URL}{id}");

    BgaTournament {
        id,
        name: scalar_str(raw.get("name"), ""),
        full_title: String::new(),
        championship_name: scalar_str(raw.get("series"), ""),
        game_name: scalar_str(raw.get("game"), "Altered"),
        status: status.to_string(),
        status_label,
        format: scalar_str(raw.get("tournament_format"), ""),
        registered: parse_numeric_i64(raw.get("players_registered")),
        max_players: parse_numeric_i64(raw.get("players_max")),
        players_min_required: parse_numeric_i64(raw.get("players_min_required")),
        players_per_match: None,
        rounds: None,
        round_limit_days: None,
        registration_opened_at: None,
        start_date: start_date.clone(),
        end_date: None,
        start_datetime,
        end_datetime: None,
        start_has_time: false,
        start_instant_iso: None,
        game_duration: nullable_scalar_str(raw.get("game_duration")),
        game_pace: nullable_scalar_str(raw.get("game_pace")),
        deck_format,
        deck_format_description: deck_detail,
        game_mode: nullable_scalar_str(raw.get("game_mode")),
        rules_format,
        allow_undo: parse_scraped_allow_undo(raw.get("allow_undo")),
        karma_required: nullable_scalar_str(raw.get("karma_required")),
        level_required: nullable_scalar_str(raw.get("level_required")),
        category: nullable_scalar_str(raw.get("category")),
        prestige: parse_numeric_i64(raw.get("xp_reward")),
        progress: None,
        is_official: false,
        date_source: start_date.map(|_| "scraped".to_string()),
        detail_enriched: true,
        detail_source: Some("scraped_json".to_string()),
        url: sanitize_http_url(raw.get("url"), &fallback_url),
    }
}

/// Normalize one tournament row from either scraped or legacy BGA JSON
/// (mirrors PHP `reNormalizeBgaTournament`).
#[must_use]
pub fn normalize_bga_tournament(raw: &Map<String, Value>) -> BgaTournament {
    if is_scraped_bga_row(raw) {
        return normalize_scraped_bga_tournament(raw);
    }

    let id = parse_numeric_i64(raw.get("id")).unwrap_or(0);
    let (start_date, end_date, date_source) = resolve_bga_dates(raw);
    let fallback_url = format!("{BGA_TOURNAMENT_BASE_URL}{id}");

    let status_label = scalar_str(
        raw.get("status_details")
            .filter(|v| !v.is_null())
            .or_else(|| raw.get("status_label").filter(|v| !v.is_null()))
            .or_else(|| raw.get("status")),
        "",
    );
    let format = scalar_str(
        raw.get("type_formatted")
            .filter(|v| !v.is_null())
            .or_else(|| raw.get("format").filter(|v| !v.is_null()))
            .or_else(|| raw.get("type")),
        "",
    );

    BgaTournament {
        id,
        name: scalar_str(raw.get("name"), ""),
        full_title: scalar_str(raw.get("full_title"), ""),
        championship_name: scalar_str(
            raw.get("championship_name")
                .filter(|v| !v.is_null())
                .or_else(|| raw.get("series")),
            "",
        ),
        game_name: scalar_str(raw.get("game_name"), ""),
        status: scalar_str(raw.get("status"), ""),
        status_label,
        format,
        registered: parse_numeric_i64(raw.get("registered")),
        max_players: parse_numeric_i64(raw.get("max_players")),
        players_min_required: None,
        players_per_match: parse_numeric_i64(raw.get("players_per_match")),
        rounds: parse_numeric_i64(raw.get("rounds")),
        round_limit_days: parse_numeric_i64(raw.get("round_limit_days")),
        registration_opened_at: nullable_scalar_str(raw.get("registration_opened_at")),
        start_date,
        end_date,
        start_datetime: nullable_scalar_str(raw.get("start_datetime")),
        end_datetime: nullable_scalar_str(raw.get("end_datetime")),
        start_has_time: false,
        start_instant_iso: None,
        game_duration: nullable_scalar_str(raw.get("game_duration")),
        game_pace: nullable_scalar_str(raw.get("game_pace")),
        deck_format: nullable_scalar_str(raw.get("deck_format")),
        deck_format_description: nullable_scalar_str(
            raw.get("deck_format_description")
                .filter(|v| !v.is_null())
                .or_else(|| raw.get("deck_format_detail")),
        ),
        game_mode: nullable_scalar_str(raw.get("game_mode")),
        rules_format: nullable_scalar_str(raw.get("rules_format")),
        allow_undo: if raw.contains_key("allow_undo") {
            parse_scraped_allow_undo(raw.get("allow_undo"))
        } else {
            None
        },
        karma_required: None,
        level_required: None,
        category: None,
        prestige: parse_numeric_i64(raw.get("prestige")),
        progress: parse_numeric_f64(raw.get("progress")),
        is_official: !is_php_empty(raw.get("is_official")),
        date_source,
        detail_enriched: !is_php_empty(raw.get("detail_enriched")),
        detail_source: None,
        url: sanitize_http_url(raw.get("url"), &fallback_url),
    }
}

/// Populate `start_has_time` and `start_instant_iso` on a [`BgaTournament`]
/// (mirrors PHP `reAugmentBgaStartInstant`).
pub fn augment_bga_start_instant(tournament: &mut BgaTournament, source_tz: Tz) {
    let raw = tournament
        .start_datetime
        .as_deref()
        .or(tournament.start_date.as_deref())
        .unwrap_or("")
        .trim();

    tournament.start_has_time = !raw.is_empty() && has_time_component(raw);
    tournament.start_instant_iso = if raw.is_empty() {
        None
    } else {
        bga_start_instant_iso(Some(raw), source_tz)
    };
}

/// Extract tournament rows and metadata from various JSON shapes (`tournaments`, `data.list`, `list`)
/// (mirrors PHP `reParseBgaJsonPayload`).
#[must_use]
pub fn parse_bga_json_payload(data: &Map<String, Value>) -> BgaParsedPayload {
    let exported_at = data
        .get("exported_at")
        .and_then(Value::as_str)
        .or_else(|| data.get("scraped_at").and_then(Value::as_str))
        .map(ToOwned::to_owned);

    let rows = if let Some(arr) = data.get("tournaments").and_then(Value::as_array)
        && !arr.is_empty()
    {
        arr.clone()
    } else if let Some(arr) = data
        .get("data")
        .and_then(Value::as_object)
        .and_then(|d| d.get("list"))
        .and_then(Value::as_array)
        && !arr.is_empty()
    {
        arr.clone()
    } else if let Some(arr) = data.get("list").and_then(Value::as_array)
        && !arr.is_empty()
    {
        arr.clone()
    } else {
        Vec::new()
    };

    BgaParsedPayload {
        exported_at,
        scraped: is_scraped_bga_payload(data),
        source: data
            .get("source")
            .and_then(|v| nullable_scalar_str(Some(v))),
        tournaments: rows,
    }
}

/// Load and normalize BGA tournaments from a JSON string (mirrors PHP `reLoadBgaTournamentsJson`).
#[must_use]
pub fn load_bga_tournaments_from_str(raw_json: &str) -> BgaLoadedData {
    let Ok(Value::Object(data)) = serde_json::from_str::<Value>(raw_json) else {
        return BgaLoadedData::default();
    };
    load_bga_tournaments_from_object(&data)
}

/// Load and normalize BGA tournaments from a file on disk (mirrors PHP `reLoadBgaTournamentsJson`).
#[must_use]
pub fn load_bga_tournaments_from_path(path: &Path) -> BgaLoadedData {
    let Ok(raw) = fs::read_to_string(path) else {
        return BgaLoadedData::default();
    };
    load_bga_tournaments_from_str(&raw)
}

/// Load and normalize BGA tournaments from a parsed JSON root object.
#[must_use]
pub fn load_bga_tournaments_from_object(data: &Map<String, Value>) -> BgaLoadedData {
    let parsed = parse_bga_json_payload(data);
    let mut list = Vec::new();

    for row_val in &parsed.tournaments {
        let Some(row) = row_val.as_object() else {
            continue;
        };
        if is_php_empty(row.get("id")) {
            continue;
        }
        let mut item = normalize_bga_tournament(row);
        if !parsed.scraped && !BGA_ALLOWED_STATUSES.contains(&item.status.as_str()) {
            continue;
        }
        let tz = resolve_bga_datetime_source_tz(data, Some(row));
        augment_bga_start_instant(&mut item, tz);
        list.push(item);
    }

    if parsed.scraped {
        sort_bga_tournaments(&mut list);
    } else {
        list.sort_by(|a, b| {
            let order = |s: &str| match s {
                "progress" => 0_u8,
                "register" => 1,
                "future" => 2,
                _ => 9,
            };
            order(&a.status)
                .cmp(&order(&b.status))
                .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
        });
    }

    let count = list.len();
    BgaLoadedData {
        exported_at: parsed.exported_at,
        source: parsed.source,
        scraped: parsed.scraped,
        tournaments: list,
        count,
    }
}

/// Sort BGA tournaments by `(start_date / start_datetime, name)` (mirrors PHP `reSortBgaTournaments`).
pub fn sort_bga_tournaments(list: &mut [BgaTournament]) {
    list.sort_by(|a, b| {
        let da = a
            .start_date
            .as_deref()
            .or(a.start_datetime.as_deref())
            .unwrap_or("");
        let db = b
            .start_date
            .as_deref()
            .or(b.start_datetime.as_deref())
            .unwrap_or("");
        if da != db {
            if da.is_empty() {
                return std::cmp::Ordering::Greater;
            }
            if db.is_empty() {
                return std::cmp::Ordering::Less;
            }
            return da.cmp(db);
        }
        a.name
            .to_ascii_lowercase()
            .cmp(&b.name.to_ascii_lowercase())
    });
}

/// Whether a BGA tournament's start is still upcoming at `now_utc`
/// (mirrors PHP `reIsBgaTournamentUpcoming`).
#[must_use]
pub fn is_bga_tournament_upcoming(tournament: &BgaTournament, now_utc: DateTime<Utc>) -> bool {
    if tournament.status == "finished" {
        return false;
    }

    if let Some(iso) = tournament.start_instant_iso.as_deref()
        && !iso.is_empty()
    {
        return match DateTime::parse_from_rfc3339(iso) {
            Ok(start) => start.with_timezone(&Utc) > now_utc,
            Err(_) => true,
        };
    }

    if let Some(start_date) = tournament.start_date.as_deref()
        && !start_date.is_empty()
    {
        let today = now_utc
            .with_timezone(&chrono_tz::Europe::Paris)
            .format("%Y-%m-%d")
            .to_string();
        return start_date >= today.as_str();
    }

    true
}

/// Filter BGA tournaments down to upcoming ones at `now_utc`
/// (mirrors PHP `reFilterBgaUpcomingTournaments`).
#[must_use]
pub fn filter_bga_upcoming_tournaments(
    tournaments: &[BgaTournament],
    now_utc: DateTime<Utc>,
) -> Vec<BgaTournament> {
    tournaments
        .iter()
        .filter(|t| is_bga_tournament_upcoming(t, now_utc))
        .cloned()
        .collect()
}

/// Deck format label without trailing parenthetical detail (mirrors PHP `reBgaDeckFormatLabel`).
#[must_use]
pub fn bga_deck_format_label(deck_format: Option<&Value>) -> String {
    match nullable_scalar_str(deck_format) {
        Some(s) if !s.is_empty() => strip_trailing_parenthetical(&s),
        _ => String::new(),
    }
}

/// String variant of [`bga_deck_format_label`].
#[must_use]
pub fn bga_deck_format_label_str(deck_format: Option<&str>) -> String {
    match deck_format {
        Some(s) if !s.is_empty() => strip_trailing_parenthetical(s),
        _ => String::new(),
    }
}

/// Whether a BGA `deck_format` represents a Frontier tournament (mirrors PHP `reIsBgaFrontierFormat`).
#[must_use]
pub fn is_bga_frontier_format(deck_format: Option<&str>) -> bool {
    is_frontier_deck_format(deck_format)
}

/// Collect unique naturally-sorted filter options from BGA tournaments
/// (mirrors PHP `reCollectBgaFilterOptions`).
#[must_use]
pub fn collect_bga_filter_options(tournaments: &[BgaTournament]) -> BgaFilterOptions {
    let mut formats = HashSet::new();
    let mut decks = HashSet::new();
    let mut paces = HashSet::new();

    for t in tournaments {
        let fmt = t.format.trim();
        if !fmt.is_empty() {
            formats.insert(fmt.to_string());
        }
        let deck = bga_deck_format_label_str(t.deck_format.as_deref());
        if !deck.is_empty() {
            decks.insert(deck);
        }
        if let Some(p) = t.game_pace.as_deref() {
            let trimmed = p.trim();
            if !trimmed.is_empty() {
                paces.insert(trimmed.to_string());
            }
        }
    }

    let mut formats: Vec<String> = formats.into_iter().collect();
    let mut decks: Vec<String> = decks.into_iter().collect();
    let mut paces: Vec<String> = paces.into_iter().collect();
    formats.sort_by(|a, b| natural_cmp_case_insensitive(a, b));
    decks.sort_by(|a, b| natural_cmp_case_insensitive(a, b));
    paces.sort_by(|a, b| natural_cmp_case_insensitive(a, b));

    BgaFilterOptions {
        formats,
        decks,
        paces,
    }
}

/// Distinct tournament format options from a raw BGA JSON document for the admin dropdown
/// (mirrors PHP `reCollectBgaAdminTournamentFormatOptions`).
#[must_use]
pub fn collect_bga_admin_tournament_format_options(raw_doc: &Value) -> Vec<String> {
    let mut set = HashSet::new();
    if let Some(arr) = raw_doc.get("tournaments").and_then(Value::as_array) {
        for row in arr {
            let Some(obj) = row.as_object() else {
                continue;
            };
            let val = obj
                .get("tournament_format")
                .filter(|v| !v.is_null())
                .or_else(|| obj.get("format").filter(|v| !v.is_null()))
                .or_else(|| obj.get("type_formatted"));
            let fmt = scalar_str(val, "");
            let trimmed = fmt.trim();
            if !trimmed.is_empty() {
                set.insert(trimmed.to_string());
            }
        }
    }
    let mut list: Vec<String> = set.into_iter().collect();
    list.sort_by(|a, b| natural_cmp_case_insensitive(a, b));
    list
}

/// Distinct deck format options for the admin dropdown: defaults plus values from raw BGA JSON
/// (mirrors PHP `reCollectBgaAdminDeckFormatOptions`).
#[must_use]
pub fn collect_bga_admin_deck_format_options(raw_doc: &Value) -> Vec<String> {
    let mut set: HashSet<String> = BGA_ADMIN_DECK_FORMATS
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    if let Some(arr) = raw_doc.get("tournaments").and_then(Value::as_array) {
        for row in arr {
            let Some(obj) = row.as_object() else {
                continue;
            };
            let deck = bga_deck_format_label(obj.get("deck_format"));
            if !deck.is_empty() {
                set.insert(deck);
            }
        }
    }
    let mut list: Vec<String> = set.into_iter().collect();
    list.sort_by(|a, b| natural_cmp_case_insensitive(a, b));
    list
}

/// Build the default empty scrape JSON document (mirrors PHP `reEmptyBgaScrapedJson`).
#[must_use]
pub fn empty_bga_scraped_json(now_utc: DateTime<Utc>) -> Value {
    json!({
        "scraped_at": now_utc.format("%Y-%m-%d").to_string(),
        "datetime_timezone": BGA_DATETIME_SOURCE_TZ,
        "source": BGA_LIST_URL,
        "game": "Altered",
        "total": 0,
        "tournaments": [],
    })
}

/// Load raw BGA JSON from disk, returning [`empty_bga_scraped_json`] if missing or invalid
/// (mirrors PHP `reLoadBgaJsonRaw`).
#[must_use]
pub fn load_bga_json_raw(path: &Path) -> Value {
    let Ok(raw) = fs::read_to_string(path) else {
        return empty_bga_scraped_json(Utc::now());
    };
    match serde_json::from_str::<Value>(&raw) {
        Ok(val @ Value::Object(_)) => val,
        _ => empty_bga_scraped_json(Utc::now()),
    }
}

/// Return raw JSON content suitable for the admin BGA JSON download endpoint
/// (mirrors PHP `reSendBgaTournamentsJsonDownload`).
#[must_use]
pub fn bga_tournaments_download_json(path: &Path, now_utc: DateTime<Utc>) -> String {
    if let Ok(content) = fs::read_to_string(path) {
        return content;
    }
    serde_json::to_string_pretty(&empty_bga_scraped_json(now_utc))
        .unwrap_or_else(|_| "{}".to_string())
}

/// Validate and canonicalize an uploaded BGA JSON payload BEFORE writing anything to disk
/// (mirrors PHP `reSaveBgaTournamentsJsonFile` + `admin/settings.php` 2 MiB check, PFB-003).
pub fn validate_and_prepare_bga_upload(
    raw_json: &str,
    max_bytes: Option<usize>,
    now_utc: DateTime<Utc>,
) -> Result<PreparedBgaDocument, BgaUploadError> {
    if let Some(limit) = max_bytes
        && raw_json.len() > limit
    {
        return Err(BgaUploadError::TooLarge {
            max_bytes: limit,
            actual_bytes: raw_json.len(),
        });
    }

    let Value::Object(mut data) =
        serde_json::from_str::<Value>(raw_json).map_err(|_| BgaUploadError::InvalidJson)?
    else {
        return Err(BgaUploadError::InvalidJson);
    };

    let parsed = parse_bga_json_payload(&data);
    if parsed.tournaments.is_empty() {
        return Err(BgaUploadError::NoTournaments);
    }

    let raw_rows: Vec<Value> = parsed
        .tournaments
        .into_iter()
        .filter(Value::is_object)
        .collect();
    if raw_rows.is_empty() {
        return Err(BgaUploadError::NoTournaments);
    }

    if parsed.scraped {
        for row_val in &raw_rows {
            let row = row_val.as_object().ok_or(BgaUploadError::InvalidJson)?;
            for field in SCRAPED_SCALAR_FIELDS {
                if let Some(val) = row.get(*field)
                    && !val.is_null()
                    && !is_json_scalar(val)
                {
                    return Err(BgaUploadError::InvalidJson);
                }
            }
            // Dry-run full normalization before writing anything.
            let preview = normalize_scraped_bga_tournament(row);
            let _ = bga_deck_format_label_str(preview.deck_format.as_deref());
        }

        // Canonicalize `list` / `data.list` into top-level `tournaments` (PFB-003).
        let has_top_tournaments = data.get("tournaments").is_some_and(Value::is_array);
        let count = raw_rows.len();
        if !has_top_tournaments {
            data.insert("tournaments".to_string(), Value::Array(raw_rows));
            data.remove("list");
            if let Some(Value::Object(inner)) = data.get_mut("data") {
                inner.remove("list");
                if inner.is_empty() {
                    data.remove("data");
                }
            }
        } else {
            data.insert("tournaments".to_string(), Value::Array(raw_rows));
        }
        data.insert("total".to_string(), json!(count));

        return Ok(PreparedBgaDocument {
            document: Value::Object(data),
            count,
            scraped: true,
        });
    }

    let mut normalized = Vec::new();
    for row_val in &raw_rows {
        let Some(row) = row_val.as_object() else {
            continue;
        };
        match row.get("id") {
            Some(id_val) if !is_php_empty(Some(id_val)) && is_json_scalar(id_val) => {}
            _ => continue,
        }
        let item = normalize_bga_tournament(row);
        let _ = bga_deck_format_label_str(item.deck_format.as_deref());
        if !BGA_ALLOWED_STATUSES.contains(&item.status.as_str()) {
            continue;
        }
        normalized.push(item);
    }

    let count = normalized.len();
    let exported_at = parsed
        .exported_at
        .unwrap_or_else(|| now_utc.to_rfc3339());
    let doc = json!({
        "exported_at": exported_at,
        "source": "boardgamearena",
        "game_id": 1909,
        "gamecateg": 3,
        "status_filter": BGA_ALLOWED_STATUSES,
        "count": count,
        "tournaments": normalized,
    });

    Ok(PreparedBgaDocument {
        document: doc,
        count,
        scraped: false,
    })
}

/// Validate and atomically save an uploaded BGA JSON file to `path`
/// (mirrors PHP `reSaveBgaTournamentsJsonFile`).
pub fn save_bga_tournaments_json_file(
    raw_json: &str,
    path: &Path,
    max_bytes: Option<usize>,
) -> Result<usize, BgaUploadError> {
    let prepared = validate_and_prepare_bga_upload(raw_json, max_bytes, Utc::now())?;
    let json = serde_json::to_string_pretty(&prepared.document)
        .map_err(|e| BgaUploadError::WriteFailed(e.to_string()))?;

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
        && !parent.is_dir()
    {
        fs::create_dir_all(parent).map_err(|e| BgaUploadError::MkdirFailed(e.to_string()))?;
    }

    write_file_atomic(path, json.as_bytes())
        .map_err(|e| BgaUploadError::WriteFailed(e.to_string()))?;

    Ok(prepared.count)
}

/// Persist scrape-format BGA JSON atomically while preserving an existing root `timezone`
/// (mirrors PHP `reSaveBgaScrapedData`, PFB-011).
pub fn save_bga_scraped_data(
    data: &mut Value,
    path: &Path,
    now_utc: DateTime<Utc>,
) -> Result<usize, BgaUploadError> {
    let Value::Object(obj) = data else {
        return Err(BgaUploadError::InvalidJson);
    };

    if !obj.get("tournaments").is_some_and(Value::is_array) {
        obj.insert("tournaments".to_string(), Value::Array(Vec::new()));
    }
    let count = obj
        .get("tournaments")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    obj.insert("total".to_string(), json!(count));

    if is_php_empty(obj.get("scraped_at")) {
        obj.insert(
            "scraped_at".to_string(),
            Value::String(now_utc.format("%Y-%m-%d").to_string()),
        );
    }
    // PFB-011: do NOT inject `datetime_timezone` if root `timezone` is already set.
    if is_php_empty(obj.get("datetime_timezone")) && is_php_empty(obj.get("timezone")) {
        obj.insert(
            "datetime_timezone".to_string(),
            Value::String(BGA_DATETIME_SOURCE_TZ.to_string()),
        );
    }
    if is_php_empty(obj.get("game")) {
        obj.insert("game".to_string(), Value::String("Altered".to_string()));
    }

    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
        && !parent.is_dir()
    {
        fs::create_dir_all(parent).map_err(|e| BgaUploadError::MkdirFailed(e.to_string()))?;
    }

    let json = serde_json::to_string_pretty(obj)
        .map_err(|e| BgaUploadError::WriteFailed(e.to_string()))?;
    write_file_atomic(path, json.as_bytes())
        .map_err(|e| BgaUploadError::WriteFailed(e.to_string()))?;

    Ok(count)
}

/// Validate admin form input and build one scrape-format tournament JSON object
/// (mirrors PHP `reBuildBgaScrapeRowFromInput`).
pub fn build_bga_scrape_row_from_input(
    input: &BgaAdminAddInput,
    allowed_formats: &[String],
    allowed_decks: &[String],
) -> Result<Value, BgaAddError> {
    let id = input.id.trim();
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BgaAddError::InvalidId);
    }

    let name = input.name.trim();
    if name.is_empty() {
        return Err(BgaAddError::MissingName);
    }

    let start_date = input.start_date.trim();
    if start_date.is_empty() || parse_strict_iso_date(start_date).is_none() {
        return Err(BgaAddError::InvalidDate);
    }

    let start_time = {
        let t = input.start_time.trim();
        if t.is_empty() { "12:00" } else { t }
    };
    if !is_valid_hhmm(start_time) {
        return Err(BgaAddError::InvalidTime);
    }
    let start_datetime = format!("{start_date}T{start_time}");

    let url = input.url.trim();
    if url.is_empty() {
        return Err(BgaAddError::MissingUrl);
    }
    if sanitize_http_url_str(url, "").is_empty() {
        return Err(BgaAddError::InvalidUrl);
    }

    let tournament_format = input.tournament_format.trim();
    if tournament_format.is_empty() {
        return Err(BgaAddError::MissingFormat);
    }
    if !allowed_formats.is_empty() && !allowed_formats.iter().any(|f| f == tournament_format) {
        return Err(BgaAddError::InvalidFormat);
    }

    let deck_format = input.deck_format.trim();
    if deck_format.is_empty() {
        return Err(BgaAddError::MissingDeck);
    }
    if !allowed_decks.iter().any(|d| d == deck_format) {
        return Err(BgaAddError::InvalidDeck);
    }

    let game_mode = input.game_mode.trim();
    if game_mode.is_empty() {
        return Err(BgaAddError::MissingGameMode);
    }

    let game_pace = input.game_pace.trim();
    if game_pace.is_empty() {
        return Err(BgaAddError::MissingPace);
    }
    if !BGA_ADMIN_PACE_OPTIONS.contains(&game_pace) {
        return Err(BgaAddError::InvalidPace);
    }

    let mut row = Map::new();
    row.insert("id".to_string(), Value::String(id.to_string()));
    row.insert("name".to_string(), Value::String(name.to_string()));
    row.insert(
        "series".to_string(),
        Value::String(input.series.trim().to_string()),
    );
    row.insert("start_datetime".to_string(), Value::String(start_datetime));
    row.insert(
        "start_timezone".to_string(),
        Value::String(BGA_DATETIME_SOURCE_TZ.to_string()),
    );
    row.insert(
        "tournament_format".to_string(),
        Value::String(tournament_format.to_string()),
    );
    row.insert(
        "deck_format".to_string(),
        Value::String(deck_format.to_string()),
    );
    row.insert(
        "game_mode".to_string(),
        Value::String(game_mode.to_string()),
    );
    row.insert(
        "game_pace".to_string(),
        Value::String(game_pace.to_string()),
    );
    row.insert(
        "game_duration".to_string(),
        Value::String(input.game_duration.trim().to_string()),
    );
    row.insert(
        "status".to_string(),
        Value::String("Open to registrations".to_string()),
    );
    row.insert("url".to_string(), Value::String(url.to_string()));

    let deck_detail = input.deck_format_detail.trim();
    if !deck_detail.is_empty() {
        row.insert(
            "deck_format_detail".to_string(),
            Value::String(deck_detail.to_string()),
        );
    }

    let max_players = input.players_max.trim();
    if !max_players.is_empty()
        && max_players.bytes().all(|b| b.is_ascii_digit())
        && let Ok(n) = max_players.parse::<i64>()
    {
        row.insert("players_max".to_string(), json!(n));
    }

    let allow_undo_raw = input.allow_undo.trim();
    if !allow_undo_raw.is_empty() {
        let lower = allow_undo_raw.to_ascii_lowercase();
        if lower == "1" || lower == "true" {
            row.insert("allow_undo".to_string(), Value::Bool(true));
        } else if lower == "0" || lower == "false" {
            row.insert("allow_undo".to_string(), Value::Bool(false));
        } else {
            return Err(BgaAddError::InvalidAllowUndo);
        }
    }

    Ok(Value::Object(row))
}

/// Append one validated admin tournament row to the on-disk BGA scrape JSON
/// (mirrors PHP `reAddBgaTournamentFromAdmin`).
pub fn add_bga_tournament_from_admin(
    input: &BgaAdminAddInput,
    path: &Path,
    now_utc: DateTime<Utc>,
) -> Result<usize, BgaAddError> {
    let mut data = load_bga_json_raw(path);
    let allowed_formats = collect_bga_admin_tournament_format_options(&data);
    let allowed_decks = collect_bga_admin_deck_format_options(&data);
    let row = build_bga_scrape_row_from_input(input, &allowed_formats, &allowed_decks)?;

    let new_id = row.get("id").and_then(Value::as_str).unwrap_or("");
    let obj = data.as_object_mut().ok_or_else(|| {
        BgaAddError::WriteFailed("root BGA JSON document is not an object".to_string())
    })?;

    if !obj.get("tournaments").is_some_and(Value::is_array) {
        obj.insert("tournaments".to_string(), Value::Array(Vec::new()));
    }

    let arr = obj
        .get_mut("tournaments")
        .and_then(Value::as_array_mut)
        .ok_or_else(|| BgaAddError::WriteFailed("tournaments is not an array".to_string()))?;

    for existing in arr.iter() {
        if let Some(ex_obj) = existing.as_object() {
            let ex_id = scalar_str(ex_obj.get("id"), "");
            if ex_id == new_id {
                return Err(BgaAddError::DuplicateId);
            }
        }
    }

    arr.push(row);
    obj.insert(
        "scraped_at".to_string(),
        Value::String(now_utc.format("%Y-%m-%d").to_string()),
    );

    save_bga_scraped_data(&mut data, path, now_utc).map_err(|err| match err {
        BgaUploadError::MkdirFailed(m) => BgaAddError::MkdirFailed(m),
        other => BgaAddError::WriteFailed(other.to_string()),
    })
}

/// Project a normalized [`BgaTournament`] into the public [`BgaEventView`] matching `api/state.php`.
#[must_use]
pub fn to_bga_event_view(b: &BgaTournament, frontier_seasons: &[FrontierSeason]) -> BgaEventView {
    let date = b
        .start_date
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned)
        .or_else(|| {
            b.start_datetime
                .as_deref()
                .filter(|s| !s.is_empty())
                .map(|s| s.chars().take(10).collect())
        })
        .unwrap_or_default();

    let deck_label = bga_deck_format_label_str(b.deck_format.as_deref());
    let frontier_color = frontier_color_for_bga_event(b.deck_format.as_deref(), &date, frontier_seasons);

    BgaEventView {
        id: b.id,
        name: b.name.clone(),
        series: b.championship_name.clone(),
        date,
        start_instant_iso: b.start_instant_iso.clone(),
        start_has_time: b.start_has_time,
        format: b.format.trim().to_string(),
        deck_format: deck_label,
        game_mode: b.game_mode.clone().unwrap_or_default(),
        game_pace: b.game_pace.as_deref().unwrap_or("").trim().to_string(),
        max_players: b.max_players.filter(|&n| n != 0),
        allow_undo: b.allow_undo,
        game_duration: b.game_duration.clone().filter(|s| !s.is_empty()),
        progress: b.progress,
        status: b.status.clone(),
        url: b.url.clone(),
        frontier_color,
        source: "bga".to_string(),
    }
}

fn first_tournament_row(data: &Map<String, Value>) -> Option<&Map<String, Value>> {
    data.get("tournaments")
        .and_then(Value::as_array)
        .and_then(|a| a.first())
        .and_then(Value::as_object)
        .or_else(|| {
            data.get("data")
                .and_then(Value::as_object)
                .and_then(|d| d.get("list"))
                .and_then(Value::as_array)
                .and_then(|a| a.first())
                .and_then(Value::as_object)
        })
        .or_else(|| {
            data.get("list")
                .and_then(Value::as_array)
                .and_then(|a| a.first())
                .and_then(Value::as_object)
        })
}

fn is_json_scalar(val: &Value) -> bool {
    matches!(val, Value::String(_) | Value::Number(_) | Value::Bool(_))
}

/// Emulate PHP `empty($v)` on JSON values.
fn is_php_empty(val: Option<&Value>) -> bool {
    match val {
        None | Some(Value::Null) => true,
        Some(Value::Bool(b)) => !b,
        Some(Value::Number(n)) => n.as_i64() == Some(0) || n.as_f64() == Some(0.0),
        Some(Value::String(s)) => s.is_empty() || s == "0",
        Some(Value::Array(a)) => a.is_empty(),
        Some(Value::Object(o)) => o.is_empty(),
    }
}

fn is_valid_hhmm(s: &str) -> bool {
    let bytes = s.as_bytes();
    if bytes.len() != 5
        || bytes[2] != b':'
        || !bytes[0].is_ascii_digit()
        || !bytes[1].is_ascii_digit()
        || !bytes[3].is_ascii_digit()
        || !bytes[4].is_ascii_digit()
    {
        return false;
    }
    let Ok(h) = s[0..2].parse::<u32>() else {
        return false;
    };
    let Ok(m) = s[3..5].parse::<u32>() else {
        return false;
    };
    NaiveTime::from_hms_opt(h, m, 0).is_some()
}

fn de_flexible_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<Value>::deserialize(deserializer)?;
    Ok(match val {
        Some(Value::String(s)) => s,
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        _ => String::new(),
    })
}
