use crate::catalog::Catalog;
use crate::model::{
    CardImageMeta, DeckCardInput, DeckHeroInput, DeckInput, DeckStatsInput, LocalizedText,
};
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

/// Default official Equinox CDN origin.
pub const DEFAULT_CDN_URL: &str = "https://cdn.alteredcore.org";
/// Maximum allowed card reference string length (matches `DECK_IMAGE_REF_MAX_LEN`).
pub const DECK_IMAGE_REF_MAX_LEN: usize = 80;
/// Maximum distinct card references allowed in a guest deck payload.
pub const DECK_IMAGE_GUEST_MAX_REFS: usize = 80;
/// Maximum distinct unique references allowed in a guest deck payload.
pub const DECK_IMAGE_GUEST_MAX_UNIQUES: usize = 20;
/// Maximum total card copies allowed in a guest deck payload.
pub const DECK_IMAGE_GUEST_MAX_COPIES: u32 = 300;

/// CDN base URL configuration matching `CDN_URL` and `COMMUNITY_CDN_URL`.
#[derive(Debug, Clone)]
pub struct CdnConfig {
    pub cdn_url: String,
    pub community_cdn_url: Option<String>,
}

impl Default for CdnConfig {
    fn default() -> Self {
        Self {
            cdn_url: DEFAULT_CDN_URL.to_owned(),
            community_cdn_url: None,
        }
    }
}

impl CdnConfig {
    pub fn new(cdn_url: impl Into<String>, community_cdn_url: Option<String>) -> Self {
        Self {
            cdn_url: cdn_url.into(),
            community_cdn_url,
        }
    }

    /// Official CDN base URL with trailing slashes stripped.
    pub fn official_base(&self) -> &str {
        let trimmed = self.cdn_url.trim().trim_end_matches('/');
        if trimmed.is_empty() {
            DEFAULT_CDN_URL
        } else {
            trimmed
        }
    }

    /// Community CDN base URL (falling back to `official_base()` when unset/blank).
    pub fn community_base(&self) -> &str {
        self.community_cdn_url
            .as_deref()
            .map(str::trim)
            .map(|s| s.trim_end_matches('/'))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| self.official_base())
    }
}

/// Parsed Altered card reference (matches PHP `CardRef`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CardRef {
    pub raw: String,
    pub full: String,
    pub set: String,
    pub product: String,
    pub faction: String,
    pub number: String,
    pub rarity: String,
    pub normalized_rarity: String,
    pub rarity_gem: String,
    pub family: String,
    pub booster_ref: String,
    pub serial: Option<String>,
}

impl CardRef {
    /// Parse a card reference string (`ALT_...` or `FAN_...`), returning `None` if invalid.
    pub fn parse(reference: &str) -> Option<Self> {
        let trimmed = reference.trim();
        let upper = trimmed.to_ascii_uppercase();
        let p: Vec<&str> = upper.split('_').collect();
        if p.len() < 6 || (p[0] != "ALT" && p[0] != "FAN") || p[4].is_empty() {
            return None;
        }
        if !p[4].bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let rarity = p[5].to_owned();
        let normalized_rarity = if rarity == "R" {
            "R1".to_owned()
        } else {
            rarity.clone()
        };
        let rarity_gem = match rarity.as_bytes().first().copied() {
            Some(b'C') => "C",
            Some(b'R') => "R",
            Some(b'U') => "U",
            Some(b'E') => "E",
            _ => "",
        }
        .to_owned();
        let num_val: u64 = p[4].parse().unwrap_or(0);
        let family = format!("{}_{:02}", p[3], num_val);

        let mut booster_parts = p.clone();
        booster_parts[2] = "B";
        let booster_ref = booster_parts.join("_");
        let set = p[1].to_owned();
        let product = p[2].to_owned();
        let faction = p[3].to_owned();
        let number = p[4].to_owned();
        let serial = p.get(6).map(|s| (*s).to_owned());

        Some(Self {
            raw: trimmed.to_owned(),
            full: upper,
            set,
            product,
            faction,
            number,
            rarity,
            normalized_rarity,
            rarity_gem,
            family,
            booster_ref,
            serial,
        })
    }

    pub fn is_unique(&self) -> bool {
        self.rarity_gem == "U"
    }
}

/// True when `reference` is a serialized Unique instance (`..._U_1234`, matching `deckImageIsUnique`).
pub fn is_unique_ref(reference: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?i)_U_\d+$").expect("valid unique regex"))
        .is_match(reference)
}

fn is_safe_ref_chars(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= DECK_IMAGE_REF_MAX_LEN
        && s.bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
}

/// Canonical official hero portrait reference (matches `CardRef::heroPortraitRef()`).
pub fn hero_portrait_ref(reference: &str) -> String {
    let trimmed = reference.trim().to_ascii_uppercase();
    if trimmed.is_empty() || !is_safe_ref_chars(&trimmed) {
        return String::new();
    }
    let raw: Vec<&str> = trimmed.split('_').collect();
    if raw.len() < 6 || (raw[0] != "ALT" && raw[0] != "FAN") {
        return String::new();
    }
    if raw[..6].iter().any(|part| part.is_empty()) {
        return String::new();
    }
    if raw.len() > 6 && raw[1] == "DUSTERCB" {
        return format!("ALT_DUSTER_A_{}_{}_{}", raw[3], raw[4], raw[5]);
    }
    let mut set = raw[1];
    for suffix in ["TOP", "CB", "OP"] {
        if let Some(stripped) = set.strip_suffix(suffix) {
            set = stripped;
            break;
        }
    }
    if set.is_empty() {
        return String::new();
    }
    if set == "BISE" {
        set = "CORE";
    }
    let product = if raw[2] == "A" || raw[2] == "P" {
        "B"
    } else {
        raw[2]
    };
    format!(
        "{}_{}_{}_{}_{}_{}",
        raw[0], set, product, raw[3], raw[4], raw[5]
    )
}

/// CDN URL of a card image; a Unique takes its common version's image (matches `deckImageCardUrl`).
pub fn card_image_url(
    reference: &str,
    lang: &str,
    has_community_images: bool,
    image_version: u32,
    cdn: &CdnConfig,
) -> String {
    static UNIQUE_SUFFIX: OnceLock<Regex> = OnceLock::new();

    let upper = reference.trim().to_ascii_uppercase();
    if !is_safe_ref_chars(&upper) {
        return String::new();
    }
    let normalized = UNIQUE_SUFFIX
        .get_or_init(|| Regex::new(r"_U_\d+$").expect("valid suffix regex"))
        .replace(&upper, "_C");
    let parts: Vec<&str> = normalized.split('_').collect();
    let set = match parts.get(1) {
        Some(s) if !s.is_empty() => *s,
        _ => return String::new(),
    };
    let is_fan = parts[0] == "FAN";
    if is_fan || has_community_images {
        let base = cdn.community_base();
        let v = if image_version > 0 {
            format!("?v={image_version}")
        } else {
            String::new()
        };
        return format!("{base}/community/cards/{lang}/{set}/{normalized}.webp{v}");
    }
    let base = cdn.official_base();
    format!("{base}/cards/{lang}/{set}/{normalized}.webp")
}

/// Hero portrait banner URL (matches `deckImageHeroBannerUrl`).
pub fn hero_banner_url(
    hero_ref: &str,
    has_community_images: bool,
    image_version: u32,
    cdn: &CdnConfig,
) -> String {
    let clean_ref = hero_ref.trim().to_ascii_uppercase();
    if !is_safe_ref_chars(&clean_ref) {
        return String::new();
    }
    let parts: Vec<&str> = clean_ref.split('_').collect();
    if parts.len() < 6 || (parts[0] != "ALT" && parts[0] != "FAN") {
        return String::new();
    }
    if parts[..6].iter().any(|p| p.is_empty()) {
        return String::new();
    }
    let is_fan = parts[0] == "FAN";
    if is_fan || has_community_images {
        let base = cdn.community_base();
        let v = if image_version > 0 {
            format!("?v={image_version}")
        } else {
            String::new()
        };
        return format!("{base}/community/cards/hero/{clean_ref}_1.webp{v}");
    }
    let portrait = hero_portrait_ref(&clean_ref);
    if !is_safe_ref_chars(&portrait) {
        return String::new();
    }
    let base = cdn.official_base();
    format!("{base}/cards/hero/{portrait}_1.webp")
}

/// Ordered CDN illustration URLs for a Unique card (matches `deckUniqueArtUrls`).
pub fn unique_art_urls(
    reference: &str,
    frame: &str,
    image_version: u32,
    has_community_images: bool,
    cdn: &CdnConfig,
) -> Vec<String> {
    static UNIQUE_RE: OnceLock<Regex> = OnceLock::new();
    let re = UNIQUE_RE.get_or_init(|| {
        Regex::new(r"(?i)^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$")
            .expect("valid unique art regex")
    });
    let Some(caps) = re.captures(reference.trim()) else {
        return Vec::new();
    };
    let id = caps[1].to_ascii_uppercase();
    let set = caps[2].to_ascii_uppercase();
    let frame = frame.trim().to_ascii_uppercase();
    let is_fan = id.starts_with("FAN_");
    let official = cdn.official_base();
    let community = cdn.community_base();

    let mut urls = Vec::new();
    if is_fan || has_community_images {
        let v = if image_version > 0 {
            format!("?v={image_version}")
        } else {
            String::new()
        };
        urls.push(format!("{community}/community/cards/assets/{set}/{id}_U.webp{v}"));
        if is_fan {
            return urls;
        }
    }
    if set == "COREKS" {
        let core_id = id.replace("_COREKS_", "_CORE_");
        urls.push(format!(
            "{official}/illustrations/CORE/{core_id}_U_FRAMELESS_{frame}.webp"
        ));
    }
    urls.push(format!(
        "{official}/illustrations/{set}/{id}_U_FRAMELESS_{frame}.webp"
    ));
    urls.push(format!("{official}/cards/assets/{set}/{id}_U.webp"));
    urls
}

/// Result of collecting community image metadata from a deck (matches `deckImageCollectCardMeta`).
#[derive(Debug, Clone, Default)]
pub struct CollectedCardMeta {
    pub card_meta: HashMap<String, CardImageMeta>,
    pub explicit_meta_refs: HashSet<String>,
}

/// Collects community image metadata keyed by uppercased trimmed ref without letting incomplete
/// card rows clobber earlier complete entries (matches `deckImageCollectCardMeta`).
pub fn collect_card_meta(deck: &DeckInput) -> CollectedCardMeta {
    let mut card_meta = HashMap::new();
    let mut explicit_meta_refs = HashSet::new();

    if let Some(hero) = deck.stats.as_ref().and_then(|s| s.hero.as_ref()) {
        let trimmed = hero.reference.trim();
        if !trimmed.is_empty() {
            let key = trimmed.to_ascii_uppercase();
            let has_comm = hero.has_community_images.unwrap_or(false);
            let complete = hero.has_community_images.is_some()
                && (!has_comm || hero.image_version.is_some());
            if complete {
                explicit_meta_refs.insert(key.clone());
            }
            card_meta.insert(
                key,
                CardImageMeta {
                    has_community_images: has_comm,
                    image_version: hero.image_version.unwrap_or(0),
                },
            );
        }
    }

    for card in &deck.cards {
        let trimmed = card.card_reference.trim();
        if trimmed.is_empty() {
            continue;
        }
        let key = trimmed.to_ascii_uppercase();
        let has_comm = card.has_community_images.unwrap_or(false);
        let complete =
            card.has_community_images.is_some() && (!has_comm || card.image_version.is_some());
        if complete {
            explicit_meta_refs.insert(key.clone());
        }
        if complete || !explicit_meta_refs.contains(&key) {
            card_meta.insert(
                key,
                CardImageMeta {
                    has_community_images: has_comm,
                    image_version: card.image_version.unwrap_or(0),
                },
            );
        }
    }

    CollectedCardMeta {
        card_meta,
        explicit_meta_refs,
    }
}

/// Validates and normalizes an untrusted guest deck JSON payload from Re:Builder
/// (exact port of `deckImageGuestDeck`).
pub fn parse_guest_deck(
    body: &serde_json::Value,
    lang: &str,
    catalog: &Catalog,
) -> Option<DeckInput> {
    static GUEST_REF_RE: OnceLock<Regex> = OnceLock::new();
    static TYPE_RE: OnceLock<Regex> = OnceLock::new();

    let obj = body.as_object()?;
    let ref_re = GUEST_REF_RE.get_or_init(|| {
        Regex::new(r"^(?:ALT|FAN)_[A-Z0-9]{1,20}(?:_[A-Z0-9]{1,20}){3,5}$")
            .expect("valid guest ref regex")
    });
    let type_re = TYPE_RE.get_or_init(|| Regex::new(r"^[A-Z_]{1,40}$").expect("valid type regex"));

    fn valid_ref<'a>(ref_re: &Regex, v: Option<&'a serde_json::Value>) -> Option<&'a str> {
        let s = v?.as_str()?;
        (s.len() <= DECK_IMAGE_REF_MAX_LEN && ref_re.is_match(s)).then_some(s)
    }

    let mut cards = Vec::new();
    let mut copies: u32 = 0;
    let mut distinct_refs = HashSet::new();
    let mut distinct_uniques = HashSet::new();

    if let Some(raw_cards) = obj.get("cards").and_then(|v| v.as_array()) {
        for raw in raw_cards.iter().take(120) {
            let Some(card_obj) = raw.as_object() else {
                continue;
            };
            let Some(reference) = valid_ref(ref_re, card_obj.get("cardReference")) else {
                continue;
            };
            let qty = parse_loose_int(card_obj.get("quantity"))
                .unwrap_or(0)
                .clamp(0, 99) as u32;
            if qty == 0 {
                continue;
            }
            distinct_refs.insert(reference.to_owned());
            if distinct_refs.len() > DECK_IMAGE_GUEST_MAX_REFS {
                return None;
            }
            if is_unique_ref(reference) {
                distinct_uniques.insert(reference.to_owned());
                if distinct_uniques.len() > DECK_IMAGE_GUEST_MAX_UNIQUES {
                    return None;
                }
            }
            copies = copies.saturating_add(qty);

            let name = resolve_guest_text(card_obj.get("name"), lang, 80);
            let card_type_reference = card_obj
                .get("cardTypeReference")
                .and_then(|v| v.as_str())
                .filter(|s| type_re.is_match(s))
                .unwrap_or("")
                .to_owned();

            let clamp_stat = |k: &str| -> Option<i32> {
                parse_loose_int(card_obj.get(k)).map(|n| n.clamp(0, 99) as i32)
            };

            let has_community_images = card_obj.get("hasCommunityImages").map(json_truthy);
            let image_version = parse_loose_int(card_obj.get("imageVersion"))
                .map(|n| n.clamp(0, 100_000) as u32);

            cards.push(DeckCardInput {
                card_reference: reference.to_owned(),
                quantity: qty,
                name,
                card_type_reference,
                main_cost: clamp_stat("mainCost"),
                recall_cost: clamp_stat("recallCost"),
                forest_power: clamp_stat("forestPower"),
                mountain_power: clamp_stat("mountainPower"),
                ocean_power: clamp_stat("oceanPower"),
                has_community_images,
                image_version,
            });
        }
    }

    let hero = obj
        .get("hero")
        .and_then(|v| v.as_object())
        .and_then(|hero_obj| {
            let reference = valid_ref(ref_re, hero_obj.get("reference"))?;
            Some(DeckHeroInput {
                reference: reference.to_owned(),
                name: resolve_guest_text(hero_obj.get("name"), lang, 80),
                has_community_images: hero_obj.get("hasCommunityImages").map(json_truthy),
                image_version: parse_loose_int(hero_obj.get("imageVersion"))
                    .map(|n| n.clamp(0, 100_000) as u32),
            })
        });

    if copies > DECK_IMAGE_GUEST_MAX_COPIES || (cards.is_empty() && hero.is_none()) {
        return None;
    }

    let format = obj
        .get("format")
        .and_then(|v| v.as_str())
        .filter(|f| catalog.formats.contains_key(*f))
        .unwrap_or("")
        .to_owned();

    Some(DeckInput {
        id: None,
        name: resolve_guest_text(obj.get("name"), lang, 120),
        format,
        is_public: false,
        updated_at: None,
        created_at: None,
        owner: None,
        user: None,
        stats: Some(DeckStatsInput { hero }),
        cards,
    })
}

fn resolve_guest_text(value: Option<&serde_json::Value>, lang: &str, max_chars: usize) -> String {
    let Some(val) = value else {
        return String::new();
    };
    let resolved = match serde_json::from_value::<LocalizedText>(val.clone()) {
        Ok(loc) => loc.resolve(lang),
        Err(_) => String::new(),
    };
    resolved.trim().chars().take(max_chars).collect()
}

fn parse_loose_int(value: Option<&serde_json::Value>) -> Option<i64> {
    let val = value?;
    if let Some(i) = val.as_i64() {
        return Some(i);
    }
    if let Some(u) = val.as_u64() {
        return i64::try_from(u).ok();
    }
    if let Some(s) = val.as_str() {
        let t = s.trim();
        if let Ok(i) = t.parse::<i64>() {
            return Some(i);
        }
        if let Ok(f) = t.parse::<f64>()
            && f.is_finite()
        {
            return Some(f.trunc() as i64);
        }
    }
    None
}

fn json_truthy(val: &serde_json::Value) -> bool {
    match val {
        serde_json::Value::Null => false,
        serde_json::Value::Bool(b) => *b,
        serde_json::Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0),
        serde_json::Value::String(s) => !s.is_empty() && s != "0",
        serde_json::Value::Array(a) => !a.is_empty(),
        serde_json::Value::Object(m) => !m.is_empty(),
    }
}
