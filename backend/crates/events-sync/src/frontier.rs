use std::collections::{HashMap, HashSet};

use chrono::Datelike;
use serde::{Deserialize, Deserializer, Serialize};
use uuid::Uuid;

use crate::date::parse_strict_iso_date;
use crate::error::{EventBrandError, FrontierSeasonError};

/// Default bar color for Frontier seasons (matching PHP `RE_FRONTIER_DEFAULT_COLOR`).
pub const FRONTIER_DEFAULT_COLOR: &str = "#2f6fed";

/// Event origin source (`physical` ATT venue or `bga` online).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EventSource {
    Physical,
    Bga,
}

impl EventSource {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Physical => "physical",
            Self::Bga => "bga",
        }
    }
}

/// Source scope for an [`EventBrand`] or calendar filter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BrandSource {
    #[default]
    All,
    Bga,
    Physical,
}

impl BrandSource {
    #[must_use]
    pub fn from_str_lossy(s: &str) -> Self {
        match s.trim() {
            "bga" => Self::Bga,
            "physical" => Self::Physical,
            _ => Self::All,
        }
    }

    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Bga => "bga",
            Self::Physical => "physical",
        }
    }
}

/// Normalized Frontier season record (exact JSON shape shared with PHP & Angular).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FrontierSeason {
    pub id: String,
    pub name: String,
    pub start_date: String,
    pub end_date: String,
    pub color: String,
}

/// Raw input for creating or updating a [`FrontierSeason`].
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct FrontierSeasonInput {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default, alias = "startDate")]
    pub start_date: String,
    #[serde(default, alias = "endDate")]
    pub end_date: String,
    #[serde(default)]
    pub color: Option<String>,
}

/// Validate and normalize one Frontier season row (mirrors PHP `reNormalizeFrontierSeason`).
#[must_use]
pub fn normalize_frontier_season(
    raw: &FrontierSeasonInput,
    generate_id: bool,
) -> Option<FrontierSeason> {
    let name = raw.name.trim();
    if name.is_empty() {
        return None;
    }

    let start_str = raw.start_date.trim();
    let end_str = raw.end_date.trim();
    let start_date = parse_strict_iso_date(start_str)?;
    let end_date = parse_strict_iso_date(end_str)?;
    if start_date > end_date {
        return None;
    }

    let raw_color = raw.color.as_deref().unwrap_or("").trim();
    let color = if raw_color.is_empty() {
        FRONTIER_DEFAULT_COLOR.to_string()
    } else if is_valid_hex_color(raw_color) {
        format!("#{}", raw_color[1..].to_ascii_lowercase())
    } else {
        return None;
    };

    let raw_id = raw.id.as_deref().unwrap_or("").trim();
    let id = if is_valid_id(raw_id, 4, 64) {
        raw_id.to_string()
    } else if generate_id {
        let hex = Uuid::new_v4().simple().to_string();
        hex[..16].to_string()
    } else {
        return None;
    };

    Some(FrontierSeason {
        id,
        name: name.to_string(),
        start_date: start_str.to_string(),
        end_date: end_str.to_string(),
        color,
    })
}

/// Load, normalize, and sort Frontier seasons from a settings JSON string
/// (mirrors PHP `reLoadFrontierSeasons`).
#[must_use]
pub fn load_frontier_seasons_json(raw_json: &str) -> Vec<FrontierSeason> {
    let Ok(rows) = serde_json::from_str::<Vec<serde_json::Value>>(raw_json) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for row in rows {
        let Ok(input) = serde_json::from_value::<FrontierSeasonInput>(row) else {
            continue;
        };
        let season = normalize_frontier_season(&input, false)
            .or_else(|| normalize_frontier_season(&input, true));
        if let Some(s) = season {
            out.push(s);
        }
    }

    sort_frontier_seasons(&mut out);
    out
}

/// Sort Frontier seasons by `(start_date, name)` ascending.
pub fn sort_frontier_seasons(seasons: &mut [FrontierSeason]) {
    seasons.sort_by(|a, b| {
        a.start_date
            .cmp(&b.start_date)
            .then_with(|| a.name.cmp(&b.name))
    });
}

/// Serialize Frontier seasons to JSON for storage (matching `reSaveFrontierSeasons`).
pub fn serialize_frontier_seasons_json(
    seasons: &[FrontierSeason],
) -> Result<String, FrontierSeasonError> {
    let mut normalized = Vec::with_capacity(seasons.len());
    for s in seasons {
        let input = FrontierSeasonInput {
            id: Some(s.id.clone()),
            name: s.name.clone(),
            start_date: s.start_date.clone(),
            end_date: s.end_date.clone(),
            color: Some(s.color.clone()),
        };
        if let Some(n) = normalize_frontier_season(&input, true) {
            normalized.push(n);
        }
    }
    sort_frontier_seasons(&mut normalized);
    serde_json::to_string(&normalized).map_err(|_| FrontierSeasonError::SaveFailed)
}

/// Upsert one Frontier season into an existing list and return the sorted result
/// (mirrors PHP `reUpsertFrontierSeason`).
pub fn upsert_frontier_season(
    existing: &[FrontierSeason],
    raw: &FrontierSeasonInput,
) -> Result<Vec<FrontierSeason>, FrontierSeasonError> {
    let generate_id = raw.id.as_deref().is_none_or(|s| s.trim().is_empty());
    let season = normalize_frontier_season(raw, generate_id).ok_or(FrontierSeasonError::Invalid)?;

    let mut next = existing.to_vec();
    if let Some(slot) = next.iter_mut().find(|s| s.id == season.id) {
        *slot = season;
    } else {
        next.push(season);
    }
    sort_frontier_seasons(&mut next);
    Ok(next)
}

/// Delete a Frontier season by `id` (mirrors PHP `reDeleteFrontierSeason`).
pub fn delete_frontier_season(
    existing: &[FrontierSeason],
    id: &str,
) -> Result<Vec<FrontierSeason>, FrontierSeasonError> {
    let id = id.trim();
    if id.is_empty() {
        return Err(FrontierSeasonError::MissingId);
    }
    let next: Vec<FrontierSeason> = existing.iter().filter(|s| s.id != id).cloned().collect();
    if next.len() == existing.len() {
        return Err(FrontierSeasonError::NotFound);
    }
    Ok(next)
}

/// Return the first Frontier season covering a calendar date (`YYYY-MM-DD` or ISO datetime prefix),
/// or `None` if no season covers it (mirrors PHP `reFrontierSeasonForDate`).
#[must_use]
pub fn frontier_season_for_date<'a>(
    date: &str,
    seasons: &'a [FrontierSeason],
) -> Option<&'a FrontierSeason> {
    let day: String = date.trim().chars().take(10).collect();
    parse_strict_iso_date(&day)?;
    seasons.iter().find(|s| {
        !s.start_date.is_empty()
            && !s.end_date.is_empty()
            && day.as_str() >= s.start_date.as_str()
            && day.as_str() <= s.end_date.as_str()
    })
}

/// Return all Frontier seasons covering a calendar date (handles overlapping seasons as in `events-calendar.ts`).
#[must_use]
pub fn frontier_seasons_for_date<'a>(
    date: &str,
    seasons: &'a [FrontierSeason],
) -> Vec<&'a FrontierSeason> {
    let day: String = date.trim().chars().take(10).collect();
    if parse_strict_iso_date(&day).is_none() {
        return Vec::new();
    }
    seasons
        .iter()
        .filter(|s| {
            !s.start_date.is_empty()
                && !s.end_date.is_empty()
                && day.as_str() >= s.start_date.as_str()
                && day.as_str() <= s.end_date.as_str()
        })
        .collect()
}

/// Compact Frontier label for narrow calendar cells (ports `frontierShortLabel` from `events-calendar.ts`).
///
/// Examples: `"Frontier #4"` -> `"#4"`, `"Season 3"` -> `"S3"`, `"LongName"` -> `"LongN…"`.
#[must_use]
pub fn frontier_short_label(name: &str) -> String {
    let raw = name.trim();
    if raw.is_empty() {
        return String::new();
    }

    // Match `#\s*(\d+)`
    if let Some(hash_idx) = raw.find('#') {
        let after = raw[hash_idx + 1..].trim_start();
        let digits: String = after.chars().take_while(char::is_ascii_digit).collect();
        if !digits.is_empty() {
            return format!("#{digits}");
        }
    }

    // Match trailing `(\d+)\s*$`
    let rev_digits: String = raw
        .chars()
        .rev()
        .take_while(char::is_ascii_digit)
        .collect();
    if !rev_digits.is_empty() {
        let digits: String = rev_digits.chars().rev().collect();
        return format!("S{digits}");
    }

    if raw.chars().count() > 6 {
        let prefix: String = raw.chars().take(5).collect();
        format!("{prefix}…")
    } else {
        raw.to_string()
    }
}

/// Whether a deck format label represents a Frontier event (mirrors PHP `reIsBgaFrontierFormat`).
#[must_use]
pub fn is_frontier_deck_format(deck_format: Option<&str>) -> bool {
    let Some(raw) = deck_format else {
        return false;
    };
    let label = strip_trailing_parenthetical(raw).to_lowercase();
    !label.is_empty() && label.contains("frontier")
}

/// Return the matching Frontier season color for a BGA event if its deck format is Frontier.
#[must_use]
pub fn frontier_color_for_bga_event(
    deck_format: Option<&str>,
    date: &str,
    seasons: &[FrontierSeason],
) -> Option<String> {
    if !is_frontier_deck_format(deck_format) {
        return None;
    }
    frontier_season_for_date(date, seasons).map(|s| s.color.clone())
}

/// Strip trailing parenthetical detail (e.g. `"Frontier (Pool 4)"` -> `"Frontier"`).
#[must_use]
pub fn strip_trailing_parenthetical(input: &str) -> String {
    let trimmed = input.trim();
    if let Some(without_close) = trimmed.strip_suffix(')')
        && let Some(open_idx) = without_close.rfind('(')
    {
        return without_close[..open_idx].trim_end().to_string();
    }
    trimmed.to_string()
}

/// Stored/hydrated event brand rule (mirrors PHP `reNormalizeEventBrand` / `reLoadEventBrands`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EventBrand {
    pub id: String,
    pub name: String,
    pub match_name: String,
    pub match_series: String,
    pub source: BrandSource,
    #[serde(default, deserialize_with = "deserialize_php_bool")]
    pub show_every_weekday: bool,
    #[serde(default)]
    pub logo_file: String,
    #[serde(default)]
    pub logo_url: String,
}

/// Public event brand payload emitted in `/api/events/state` (`eventBrands`, matching PHP `reEventBrandsForJs` and TS `EventBrand`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EventBrandPublic {
    pub id: String,
    pub name: String,
    pub match_name: String,
    pub match_series: String,
    pub source: BrandSource,
    pub show_every_weekday: bool,
    pub logo_url: String,
}

impl From<&EventBrand> for EventBrandPublic {
    fn from(brand: &EventBrand) -> Self {
        Self {
            id: brand.id.clone(),
            name: brand.name.clone(),
            match_name: brand.match_name.clone(),
            match_series: brand.match_series.clone(),
            source: brand.source,
            show_every_weekday: brand.show_every_weekday,
            logo_url: brand.logo_url.clone(),
        }
    }
}

/// Raw input for creating/normalizing an [`EventBrand`].
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct EventBrandInput {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default, alias = "matchName")]
    pub match_name: String,
    #[serde(default, alias = "matchSeries")]
    pub match_series: String,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(
        default,
        alias = "showEveryWeekday",
        deserialize_with = "deserialize_php_bool"
    )]
    pub show_every_weekday: bool,
    /// Legacy alias accepted by PHP `reNormalizeEventBrand`.
    #[serde(default, deserialize_with = "deserialize_php_bool")]
    pub show_every_monday: bool,
    #[serde(default, alias = "logoFile")]
    pub logo_file: Option<String>,
    #[serde(default, alias = "logoUrl")]
    pub logo_url: Option<String>,
}

/// Validate and normalize one event brand rule (mirrors PHP `reNormalizeEventBrand`).
#[must_use]
pub fn normalize_event_brand(raw: &EventBrandInput, generate_id: bool) -> Option<EventBrand> {
    let name = raw.name.trim();
    if name.is_empty() {
        return None;
    }

    let match_name = raw.match_name.trim();
    let match_series = raw.match_series.trim();
    let show_every_weekday = raw.show_every_weekday || raw.show_every_monday;
    if match_name.is_empty() && match_series.is_empty() && !show_every_weekday {
        return None;
    }

    let source = raw
        .source
        .as_deref()
        .map_or(BrandSource::All, BrandSource::from_str_lossy);

    let raw_id = raw.id.as_deref().unwrap_or("").trim();
    let id = if is_valid_id(raw_id, 2, 64) {
        raw_id.to_string()
    } else if generate_id {
        let hex = Uuid::new_v4().simple().to_string();
        format!("b{}", &hex[..12])
    } else {
        return None;
    };

    let logo_file = sanitize_basename(raw.logo_file.as_deref().unwrap_or(""));
    let logo_url = raw.logo_url.as_deref().unwrap_or("").trim().to_string();

    Some(EventBrand {
        id,
        name: truncate_chars(name, 120),
        match_name: truncate_chars(match_name, 120),
        match_series: truncate_chars(match_series, 120),
        source,
        show_every_weekday,
        logo_file,
        logo_url,
    })
}

/// Load event brands from settings JSON and hydrate `logo_url` using `resolve_logo_url`
/// (mirrors PHP `reLoadEventBrands`).
#[must_use]
pub fn load_event_brands_json<F>(raw_json: &str, resolve_logo_url: F) -> Vec<EventBrand>
where
    F: Fn(&str) -> String,
{
    if raw_json.trim().is_empty() {
        return Vec::new();
    }
    let Ok(rows) = serde_json::from_str::<Vec<serde_json::Value>>(raw_json) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for row in rows {
        let Ok(input) = serde_json::from_value::<EventBrandInput>(row) else {
            continue;
        };
        if let Some(mut brand) = normalize_event_brand(&input, false) {
            if !brand.logo_file.is_empty() {
                brand.logo_url = resolve_logo_url(&brand.logo_file);
            }
            out.push(brand);
        }
    }
    out
}

/// Filter hydrated event brands down to those with a non-empty `logo_url` for the public API
/// (mirrors PHP `reEventBrandsForJs`).
#[must_use]
pub fn event_brands_for_js(brands: &[EventBrand]) -> Vec<EventBrandPublic> {
    brands
        .iter()
        .filter(|b| !b.logo_url.is_empty())
        .map(EventBrandPublic::from)
        .collect()
}

/// Serialize event brands for storage in `re_event_brands` setting
/// (mirrors PHP `reSaveEventBrands`, encoding `show_every_weekday` as `1`/`0`).
pub fn serialize_event_brands_json(brands: &[EventBrand]) -> Result<String, EventBrandError> {
    #[derive(Serialize)]
    struct PersistedBrand<'a> {
        id: &'a str,
        name: &'a str,
        match_name: &'a str,
        match_series: &'a str,
        source: BrandSource,
        show_every_weekday: u8,
        logo_file: &'a str,
    }

    let persisted: Vec<PersistedBrand<'_>> = brands
        .iter()
        .map(|b| PersistedBrand {
            id: &b.id,
            name: &b.name,
            match_name: &b.match_name,
            match_series: &b.match_series,
            source: b.source,
            show_every_weekday: u8::from(b.show_every_weekday),
            logo_file: &b.logo_file,
        })
        .collect();

    serde_json::to_string(&persisted).map_err(|_| EventBrandError::SaveFailed)
}

/// Upsert an event brand in-memory (matching `reUpsertEventBrand` validation rules).
///
/// When creating a new brand (no existing matching `id`), `new_logo_file` must be `Some(non_empty)`.
pub fn upsert_event_brand(
    existing: &[EventBrand],
    raw: &EventBrandInput,
    new_logo_file: Option<&str>,
) -> Result<Vec<EventBrand>, EventBrandError> {
    let incoming_id = raw.id.as_deref().unwrap_or("").trim();
    let prev = if incoming_id.is_empty() {
        None
    } else {
        existing.iter().find(|b| b.id == incoming_id)
    };

    let has_new_logo = new_logo_file.is_some_and(|f| !sanitize_basename(f).is_empty());
    if prev.is_none() && !has_new_logo {
        return Err(EventBrandError::EmptyFile);
    }

    let mut brand = normalize_event_brand(raw, prev.is_none()).ok_or(EventBrandError::Invalid)?;
    if let Some(p) = prev {
        brand.id.clone_from(&p.id);
        brand.logo_file.clone_from(&p.logo_file);
        brand.logo_url.clone_from(&p.logo_url);
    }
    if let Some(file) = new_logo_file {
        let clean = sanitize_basename(file);
        if !clean.is_empty() {
            brand.logo_file = clean;
        }
    }

    let mut next = existing.to_vec();
    if let Some(slot) = next.iter_mut().find(|b| b.id == brand.id) {
        *slot = brand;
    } else {
        next.push(brand);
    }
    Ok(next)
}

/// Delete an event brand by `id` (mirrors PHP `reDeleteEventBrand`).
pub fn delete_event_brand(
    existing: &[EventBrand],
    id: &str,
) -> Result<(Vec<EventBrand>, EventBrand), EventBrandError> {
    let id = id.trim();
    if id.is_empty() {
        return Err(EventBrandError::NotFound);
    }
    let mut removed = None;
    let mut next = Vec::with_capacity(existing.len());
    for b in existing {
        if b.id == id && removed.is_none() {
            removed = Some(b.clone());
        } else {
            next.push(b.clone());
        }
    }
    match removed {
        Some(found) => Ok((next, found)),
        None => Err(EventBrandError::NotFound),
    }
}

/// Subject attributes used to evaluate brand matching rules.
#[derive(Debug, Clone, Copy)]
pub struct BrandMatchSubject<'a> {
    pub name: &'a str,
    pub series: &'a str,
    pub source: EventSource,
}

/// Match an event against an [`EventBrandPublic`] rule
/// (exact port of `eventMatchesBrand` in `events-calendar.ts`).
#[must_use]
pub fn event_matches_brand(ev: BrandMatchSubject<'_>, brand: &EventBrandPublic) -> bool {
    if brand.source == BrandSource::Bga && ev.source != EventSource::Bga {
        return false;
    }
    if brand.source == BrandSource::Physical && ev.source == EventSource::Bga {
        return false;
    }

    let name = ev.name.to_lowercase();
    let series = ev.series.to_lowercase();
    let name_needle = brand.match_name.to_lowercase();
    let series_needle = brand.match_series.to_lowercase();

    if name_needle.is_empty() && series_needle.is_empty() {
        return false;
    }
    if !name_needle.is_empty() && !name.contains(&name_needle) && !series.contains(&name_needle) {
        return false;
    }
    if !series_needle.is_empty() && !series.contains(&series_needle) {
        return false;
    }
    true
}

/// Return all public brands (with non-empty `logo_url`) matching `ev`
/// (exact port of `brandsForEvent` in `events-calendar.ts`).
#[must_use]
pub fn brands_for_event<'a>(
    ev: BrandMatchSubject<'_>,
    brands: &'a [EventBrandPublic],
) -> Vec<&'a EventBrandPublic> {
    brands
        .iter()
        .filter(|brand| !brand.logo_url.is_empty() && event_matches_brand(ev, brand))
        .collect()
}

/// Return the primary (first matching) brand for `ev`.
#[must_use]
pub fn primary_brand_for_event<'a>(
    ev: BrandMatchSubject<'_>,
    brands: &'a [EventBrandPublic],
) -> Option<&'a EventBrandPublic> {
    brands
        .iter()
        .find(|brand| !brand.logo_url.is_empty() && event_matches_brand(ev, brand))
}

/// Compute recurring weekday sets (`0 = Sunday .. 6 = Saturday`) per brand within `(year, month)`
/// (exact port of `weekdayFillsForMonth` in `events-calendar.ts`).
///
/// `month` is 1-based (`1..=12`).
#[must_use]
pub fn weekday_fills_for_month<T, F>(
    events_by_date: &HashMap<String, Vec<T>>,
    brands: &[EventBrandPublic],
    year: i32,
    month: u32,
    as_subject: F,
) -> HashMap<String, HashSet<u32>>
where
    F: Fn(&T) -> BrandMatchSubject<'_>,
{
    let prefix = format!("{year:04}-{month:02}-");
    let mut fills = HashMap::new();

    for brand in brands {
        if brand.logo_url.is_empty()
            || !brand.show_every_weekday
            || brand.source == BrandSource::Physical
        {
            continue;
        }
        let mut weekdays = HashSet::new();
        for (date_key, events) in events_by_date {
            if !date_key.starts_with(&prefix) {
                continue;
            }
            if events
                .iter()
                .any(|ev| event_matches_brand(as_subject(ev), brand))
                && let Some(date) = parse_strict_iso_date(date_key)
            {
                weekdays.insert(date.weekday().num_days_from_sunday());
            }
        }
        fills.insert(brand.id.clone(), weekdays);
    }

    fills
}

/// Return brands to display on a calendar cell for `date_key`, combining direct event matches
/// with monthly `show_every_weekday` recurrence (exact port of `dayMatchingBrands`).
#[must_use]
pub fn day_matching_brands<'a, T, F>(
    day_events: &[T],
    date_key: &str,
    source_filter: BrandSource,
    brands: &'a [EventBrandPublic],
    weekday_fills: &HashMap<String, HashSet<u32>>,
    as_subject: F,
) -> Vec<&'a EventBrandPublic>
where
    F: Fn(&T) -> BrandMatchSubject<'_>,
{
    let weekday = parse_strict_iso_date(date_key).map(|d| d.weekday().num_days_from_sunday());
    let mut matched = Vec::new();
    let mut seen = HashSet::new();

    for brand in brands {
        if brand.logo_url.is_empty() || seen.contains(brand.id.as_str()) {
            continue;
        }
        let mut show = day_events
            .iter()
            .any(|ev| event_matches_brand(as_subject(ev), brand));
        if !show
            && let Some(wd) = weekday
            && weekday_fills.get(&brand.id).is_some_and(|s| s.contains(&wd))
            && source_filter != BrandSource::Physical
        {
            show = brand.source != BrandSource::Physical;
        }
        if show {
            seen.insert(brand.id.as_str());
            matched.push(brand);
        }
    }

    matched
}

/// Filter criteria for unified event lists (source, BGA format/deck/pace, Frontier season, brand, tier/type).
#[derive(Debug, Clone, Default)]
pub struct EventFilter {
    pub source: BrandSource,
    pub format: Option<String>,
    pub deck_format: Option<String>,
    pub game_pace: Option<String>,
    pub frontier_only: bool,
    pub frontier_season_id: Option<String>,
    pub brand_id: Option<String>,
    pub event_type: Option<String>,
    pub tier: Option<String>,
}

fn is_valid_hex_color(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

fn is_valid_id(s: &str, min_len: usize, max_len: usize) -> bool {
    let len = s.len();
    (min_len..=max_len).contains(&len)
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    s.chars().take(max_chars).collect()
}

fn sanitize_basename(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let base = trimmed.rsplit(['/', '\\']).next().unwrap_or("");
    if base.is_empty()
        || base == "."
        || base == ".."
        || !base
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return String::new();
    }
    base.to_string()
}

fn deserialize_php_bool<'de, D>(deserializer: D) -> Result<bool, D::Error>
where
    D: Deserializer<'de>,
{
    let val = serde_json::Value::deserialize(deserializer)?;
    Ok(match val {
        serde_json::Value::Bool(b) => b,
        serde_json::Value::Number(n) => n.as_i64().is_some_and(|i| i != 0)
            || n.as_f64().is_some_and(|f| f != 0.0),
        serde_json::Value::String(s) => {
            let t = s.trim();
            !t.is_empty() && t != "0" && !t.eq_ignore_ascii_case("false")
        }
        _ => false,
    })
}
