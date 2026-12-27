use crate::cdn::CardRef;
use crate::error::DeckImageError;
use crate::model::DeckInput;
use md5::{Digest, Md5};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::OnceLock;

/// Bump to invalidate cached deck preview images after layout changes (matches `DECK_IMAGE_VERSION`).
pub const DECK_IMAGE_VERSION: u32 = 17;

/// Fallback faction accent hex color when hero/faction is missing or invalid.
pub const DEFAULT_ACCENT_HEX: &str = "#5b5566";

/// Faction metadata entry (color + localized names).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FactionEntry {
    pub color: String,
    #[serde(default)]
    pub en: String,
    #[serde(default)]
    pub fr: String,
}

/// Catalog of factions, formats, card types, and biome powers sourced from `altered.json`.
#[derive(Debug, Clone)]
pub struct Catalog {
    pub factions: HashMap<String, FactionEntry>,
    pub formats: HashMap<String, HashMap<String, String>>,
    pub types: HashMap<String, HashMap<String, String>>,
    pub powers: HashMap<String, HashMap<String, String>>,
}

impl Default for Catalog {
    fn default() -> Self {
        let mut factions = HashMap::new();
        for (code, en, fr, color) in [
            ("AX", "Axiom", "Axiom", "#8c432a"),
            ("BR", "Bravos", "Bravos", "#c32637"),
            ("LY", "Lyra", "Lyra", "#cf4171"),
            ("MU", "Muna", "Muna", "#3d6b42"),
            ("OR", "Ordis", "Ordis", "#0f6593"),
            ("YZ", "Yzmir", "Yzmir", "#764891"),
        ] {
            factions.insert(
                code.to_owned(),
                FactionEntry {
                    color: color.to_owned(),
                    en: en.to_owned(),
                    fr: fr.to_owned(),
                },
            );
        }

        let mut formats = HashMap::new();
        for (key, en, fr) in [
            ("standard", "Standard All Uniques", "Standard All Uniques"),
            ("frontier", "Frontier", "Frontier"),
            ("nuc", "Standard No Unique", "Standard No Unique"),
            ("singleton", "Singleton", "Singleton"),
            ("singleton_nuc", "Singleton No Unique", "Singleton No Unique"),
            ("sandbox", "Sandbox", "Sandbox"),
            ("test", "Test", "Test"),
        ] {
            formats.insert(
                key.to_owned(),
                HashMap::from([
                    ("en".to_owned(), en.to_owned()),
                    ("fr".to_owned(), fr.to_owned()),
                ]),
            );
        }

        let mut types = HashMap::new();
        for (key, en, fr) in [
            ("HERO", "Hero", "Héros"),
            ("CHARACTER", "Character", "Personnage"),
            ("SPELL", "Spell", "Sort"),
            ("PERMANENT", "Permanent", "Permanent"),
            ("LANDMARK_PERMANENT", "Landmark Permanent", "Repère Permanent"),
            (
                "EXPEDITION_PERMANENT",
                "Expedition Permanent",
                "Permanent d'Expédition",
            ),
            ("TOKEN", "Token", "Jeton"),
            ("TOKEN_LANDMARK_PERMANENT", "Token Landmark", "Jeton Repère"),
            ("TOKEN_MANA", "Mana", "Mana"),
        ] {
            types.insert(
                key.to_owned(),
                HashMap::from([
                    ("en".to_owned(), en.to_owned()),
                    ("fr".to_owned(), fr.to_owned()),
                ]),
            );
        }

        let mut powers = HashMap::new();
        for (key, en, fr) in [
            ("ocean", "Ocean", "Océan"),
            ("mountain", "Mountain", "Montagne"),
            ("forest", "Forest", "Forêt"),
        ] {
            powers.insert(
                key.to_owned(),
                HashMap::from([
                    ("en".to_owned(), en.to_owned()),
                    ("fr".to_owned(), fr.to_owned()),
                ]),
            );
        }

        Self {
            factions,
            formats,
            types,
            powers,
        }
    }
}

impl Catalog {
    /// Load catalog data from an `altered.json` file (UTF-8 BOM safe).
    pub fn from_altered_json_file(path: impl AsRef<Path>) -> Result<Self, DeckImageError> {
        let path_ref = path.as_ref();
        let raw = std::fs::read_to_string(path_ref).map_err(|source| DeckImageError::AssetIo {
            path: path_ref.to_path_buf(),
            source,
        })?;
        Self::from_altered_json_str(&raw)
    }

    /// Parse catalog data from `altered.json` text (UTF-8 BOM safe).
    pub fn from_altered_json_str(raw: &str) -> Result<Self, DeckImageError> {
        let clean = raw.strip_prefix('\u{feff}').unwrap_or(raw);
        let root: serde_json::Value = serde_json::from_str(clean)?;
        let mut catalog = Self::default();

        if let Some(obj) = root.get("factions").and_then(|v| v.as_object()) {
            let mut parsed = HashMap::new();
            for (code, val) in obj {
                let color = val
                    .get("color")
                    .and_then(|v| v.as_str())
                    .unwrap_or(DEFAULT_ACCENT_HEX)
                    .to_owned();
                let en = val
                    .get("en")
                    .and_then(|v| v.as_str())
                    .unwrap_or(code)
                    .to_owned();
                let fr = val
                    .get("fr")
                    .and_then(|v| v.as_str())
                    .unwrap_or(&en)
                    .to_owned();
                parsed.insert(code.clone(), FactionEntry { color, en, fr });
            }
            if !parsed.is_empty() {
                catalog.factions = parsed;
            }
        }

        if let Some(obj) = root.get("formats").and_then(|v| v.as_object()) {
            catalog.formats = extract_string_maps(obj);
        }
        if let Some(obj) = root.get("types").and_then(|v| v.as_object()) {
            catalog.types = extract_string_maps(obj);
        }
        if let Some(obj) = root.get("powers").and_then(|v| v.as_object()) {
            catalog.powers = extract_string_maps(obj);
        }

        Ok(catalog)
    }

    /// Localized labels used across the deck preview image (matches `deckImageLabels`).
    pub fn labels(&self, lang: &str) -> DeckImageLabels {
        let l = if lang == "fr" { "fr" } else { "en" };

        let type_pair = |key: &str, fallback: &str| -> [String; 2] {
            let name = self
                .types
                .get(key)
                .and_then(|m| m.get(l))
                .map(String::as_str)
                .unwrap_or(fallback);
            [name.to_owned(), format!("{name}s")]
        };

        let biome_name = |key: &str, fallback: &str| -> String {
            self.powers
                .get(key)
                .and_then(|m| m.get(l))
                .cloned()
                .unwrap_or_else(|| fallback.to_owned())
        };

        let (curve, hand, reserve, power, unique, uniques, other) = if l == "fr" {
            (
                "Courbe de coût",
                "Main",
                "Réserve",
                "Puissance totale",
                "Unique",
                ["Unique".to_owned(), "Uniques".to_owned()],
                ["Autre".to_owned(), "Autres".to_owned()],
            )
        } else {
            (
                "Cost curve",
                "Hand",
                "Reserve",
                "Total power",
                "Unique",
                ["Unique".to_owned(), "Uniques".to_owned()],
                ["Other".to_owned(), "Others".to_owned()],
            )
        };

        DeckImageLabels {
            curve: curve.to_owned(),
            hand: hand.to_owned(),
            reserve: reserve.to_owned(),
            power: power.to_owned(),
            unique: unique.to_owned(),
            uniques,
            biomes: [
                ('O', biome_name("ocean", "Ocean")),
                ('M', biome_name("mountain", "Mountain")),
                ('F', biome_name("forest", "Forest")),
            ],
            types: [
                type_pair("CHARACTER", "Character"),
                type_pair("SPELL", "Spell"),
                type_pair("PERMANENT", "Permanent"),
                other,
            ],
        }
    }
}

fn extract_string_maps(
    obj: &serde_json::Map<String, serde_json::Value>,
) -> HashMap<String, HashMap<String, String>> {
    let mut out = HashMap::new();
    for (k, val) in obj {
        if let Some(inner) = val.as_object() {
            let mut map = HashMap::new();
            for (ik, iv) in inner {
                if let Some(s) = iv.as_str() {
                    map.insert(ik.clone(), s.to_owned());
                }
            }
            out.insert(k.clone(), map);
        }
    }
    out
}

/// Localized labels rendered onto the deck preview banner and card sections.
#[derive(Debug, Clone)]
pub struct DeckImageLabels {
    pub curve: String,
    pub hand: String,
    pub reserve: String,
    pub power: String,
    pub unique: String,
    pub uniques: [String; 2],
    /// Biome labels in display order: `O` (Ocean), `M` (Mountain), `F` (Forest).
    pub biomes: [(char, String); 3],
    /// `[singular, plural]` per type group: Character, Spell, Permanent, Other.
    pub types: [[String; 2]; 4],
}

/// Link preview metadata for a public deck (matches `deckPreviewMeta` in `preview.php`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeckPreviewMeta {
    pub title: String,
    pub description: Option<String>,
    pub image: Option<String>,
    #[serde(rename = "themeColor")]
    pub theme_color: Option<String>,
    pub oembed: Option<String>,
}

/// Normalize content language to one of `en`, `fr`, `es`, `it`, `de` (defaults to `"en"`).
pub fn deck_preview_lang(lang: &str) -> &'static str {
    match lang {
        "fr" => "fr",
        "es" => "es",
        "it" => "it",
        "de" => "de",
        _ => "en",
    }
}

/// 10-char lowercase hex MD5 version string of a deck's `updatedAt` (or `createdAt`),
/// matching `deckPreviewVersion()`.
pub fn deck_preview_version(deck: &DeckInput) -> String {
    let ts = deck
        .updated_at
        .as_deref()
        .filter(|s| !s.is_empty())
        .or_else(|| deck.created_at.as_deref().filter(|s| !s.is_empty()))
        .unwrap_or("");
    md5_hex(ts)[..10].to_owned()
}

/// Lowercase 32-char hex MD5 digest helper.
pub fn md5_hex(input: &str) -> String {
    let digest = Md5::digest(input.as_bytes());
    let mut out = String::with_capacity(32);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

/// True when `id` is a valid UUID (matching `deckPreviewValidId`).
pub fn deck_preview_valid_id(id: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
            .expect("valid uuid regex")
    })
    .is_match(id)
}

/// Faction code of the deck's hero (e.g. `ALT_CORE_B_LY_01_C` -> `Some("LY")`), `None` if absent or unknown.
pub fn deck_preview_faction(deck: &DeckInput, catalog: &Catalog) -> Option<String> {
    let hero_ref = deck
        .stats
        .as_ref()
        .and_then(|s| s.hero.as_ref())
        .map(|h| h.reference.as_str())
        .unwrap_or("");
    let parsed = CardRef::parse(hero_ref)?;
    catalog
        .factions
        .contains_key(&parsed.faction)
        .then_some(parsed.faction)
}

/// Parse a `#rrggbb` or `rrggbb` hex string into `(r, g, b)`. Falls back to `#5b5566`.
pub fn parse_hex_rgb(hex: &str) -> [u8; 3] {
    let clean = hex.trim_start_matches('#');
    if clean.len() == 6 && clean.bytes().all(|b| b.is_ascii_hexdigit()) {
        let r = u8::from_str_radix(&clean[0..2], 16).unwrap_or(0x5b);
        let g = u8::from_str_radix(&clean[2..4], 16).unwrap_or(0x55);
        let b = u8::from_str_radix(&clean[4..6], 16).unwrap_or(0x66);
        return [r, g, b];
    }
    [0x5b, 0x55, 0x66]
}

/// Returns `(accent_hex, panel_hex)` matching `deckPreviewColors()`.
/// `panel_hex` is `accent` with each RGB channel darkened by `* 0.58`.
pub fn deck_preview_colors(deck: &DeckInput, catalog: &Catalog) -> (String, String) {
    let raw_accent = deck_preview_faction(deck, catalog)
        .and_then(|f| catalog.factions.get(&f))
        .map(|entry| entry.color.as_str())
        .unwrap_or(DEFAULT_ACCENT_HEX);

    let accent = if raw_accent.len() == 7
        && raw_accent.starts_with('#')
        && raw_accent[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        raw_accent.to_owned()
    } else {
        DEFAULT_ACCENT_HEX.to_owned()
    };

    let [r, g, b] = parse_hex_rgb(&accent);
    let darken = |c: u8| -> u8 { (f64::from(c) * 0.58).round().clamp(0.0, 255.0) as u8 };
    let panel = format!("#{:02x}{:02x}{:02x}", darken(r), darken(g), darken(b));
    (accent, panel)
}

/// Format display name from catalog (`altered.json`), or empty string when unknown.
pub fn deck_preview_format_name(format: &str, lang: &str, catalog: &Catalog) -> String {
    catalog
        .formats
        .get(format)
        .and_then(|m| m.get(lang).or_else(|| m.get("en")))
        .cloned()
        .unwrap_or_default()
}

/// Author's display name (`owner.pseudo`, falling back to legacy `user.username`).
pub fn deck_preview_author(deck: &DeckInput) -> Option<String> {
    if let Some(pseudo) = deck
        .owner
        .as_ref()
        .and_then(|o| o.pseudo.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(pseudo.to_owned());
    }
    deck.user
        .as_ref()
        .and_then(|u| u.username.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// `"Hero · Format"` (omitting empty segments), matching `deckPreviewDescription()`.
pub fn deck_preview_description(deck: &DeckInput, lang: &str, catalog: &Catalog) -> String {
    let hero = deck
        .stats
        .as_ref()
        .and_then(|s| s.hero.as_ref())
        .map(|h| h.name.trim())
        .unwrap_or("");
    let format = deck_preview_format_name(&deck.format, lang, catalog);
    let mut parts = Vec::with_capacity(2);
    if !hero.is_empty() {
        parts.push(hero.to_owned());
    }
    if !format.is_empty() {
        parts.push(format);
    }
    parts.join(" · ")
}

/// `"par {author}"` (French) or `"by {author}"`, or `None` when author is absent.
pub fn deck_preview_by_line(deck: &DeckInput, lang: &str) -> Option<String> {
    let author = deck_preview_author(deck)?;
    let prefix = if lang == "fr" { "par " } else { "by " };
    Some(format!("{prefix}{author}"))
}

/// Computes OpenGraph / oEmbed link preview metadata (matches `deckPreviewMeta()`).
pub fn deck_preview_meta(
    deck: &DeckInput,
    lang: &str,
    base_url: &str,
    catalog: &Catalog,
) -> DeckPreviewMeta {
    let title = deck.name.trim().to_owned();
    let id = deck.id.as_deref().unwrap_or("");
    if !deck.is_public || !deck_preview_valid_id(id) {
        return DeckPreviewMeta {
            title,
            description: None,
            image: None,
            theme_color: None,
            oembed: None,
        };
    }

    let lang = deck_preview_lang(lang);
    let desc = deck_preview_description(deck, lang, catalog);
    let version = deck_preview_version(deck);
    let base = base_url.trim_end_matches('/');
    let (accent, _) = deck_preview_colors(deck, catalog);
    let oembed = deck_preview_author(deck)
        .map(|_| format!("{base}/api/cards/deck-oembed?id={id}&lang={lang}"));

    DeckPreviewMeta {
        title,
        description: (!desc.is_empty()).then_some(desc),
        image: Some(format!(
            "{base}/api/cards/deck-image?id={id}&lang={lang}&v={version}"
        )),
        theme_color: Some(accent),
        oembed,
    }
}
