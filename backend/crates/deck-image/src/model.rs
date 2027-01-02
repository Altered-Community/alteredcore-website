use serde::{Deserialize, Deserializer, Serialize};
use std::collections::HashMap;

/// Deserialize an explicit JSON `null` (or missing field when paired with `#[serde(default)]`) as
/// `T::default()`, matching upstream APIs (e.g. DeckApi) that serialize nullable fields as `null`.
fn deserialize_null_default<'de, D, T>(deserializer: D) -> Result<T, D::Error>
where
    T: Default + Deserialize<'de>,
    D: Deserializer<'de>,
{
    Ok(Option::<T>::deserialize(deserializer)?.unwrap_or_default())
}

/// A string that may come either as a plain string or a locale map (`{"en": "...", "fr": "..."}`
/// or `{"en_US": "...", "fr_FR": "..."}`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum LocalizedText {
    Plain(String),
    Map(HashMap<String, String>),
}

impl Default for LocalizedText {
    fn default() -> Self {
        Self::Plain(String::new())
    }
}

impl From<&str> for LocalizedText {
    fn from(s: &str) -> Self {
        Self::Plain(s.to_owned())
    }
}

impl From<String> for LocalizedText {
    fn from(s: String) -> Self {
        Self::Plain(s)
    }
}

impl LocalizedText {
    /// Resolve text for the requested language (`en`, `fr`, ...), falling back to `en` or the first
    /// non-empty entry in the map (matching `deckUniqueLocalized` and `deckImageGuestDeck`).
    pub fn resolve(&self, lang: &str) -> String {
        match self {
            Self::Plain(s) => s.clone(),
            Self::Map(map) => {
                if let Some(v) = map.get(lang).filter(|s| !s.is_empty()) {
                    return v.clone();
                }
                let full_lang = full_locale_key(lang);
                if let Some(v) = map.get(full_lang).filter(|s| !s.is_empty()) {
                    return v.clone();
                }
                if let Some(v) = map.get("en").filter(|s| !s.is_empty()) {
                    return v.clone();
                }
                if let Some(v) = map.get("en_US").filter(|s| !s.is_empty()) {
                    return v.clone();
                }
                let mut keys: Vec<&String> = map.keys().collect();
                keys.sort();
                for key in keys {
                    if let Some(v) = map.get(key)
                        && !v.is_empty()
                    {
                        return v.clone();
                    }
                }
                String::new()
            }
        }
    }
}

fn full_locale_key(lang: &str) -> &'static str {
    match lang {
        "fr" => "fr_FR",
        "es" => "es_ES",
        "de" => "de_DE",
        "it" => "it_IT",
        _ => "en_US",
    }
}

/// Community image metadata tracked per card/hero reference.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardImageMeta {
    #[serde(
        rename = "hasCommunityImages",
        default,
        deserialize_with = "deserialize_null_default"
    )]
    pub has_community_images: bool,
    #[serde(
        rename = "imageVersion",
        default,
        deserialize_with = "deserialize_null_default"
    )]
    pub image_version: u32,
}

/// Input deck payload matching the Decks API / Re:Builder guest deck schema consumed by `image.php`
/// and `preview.php`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeckInput {
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub format: String,
    #[serde(
        rename = "isPublic",
        default,
        deserialize_with = "deserialize_null_default"
    )]
    pub is_public: bool,
    #[serde(rename = "updatedAt", default)]
    pub updated_at: Option<String>,
    #[serde(rename = "createdAt", default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub owner: Option<DeckOwner>,
    #[serde(default)]
    pub user: Option<DeckLegacyUser>,
    #[serde(default)]
    pub stats: Option<DeckStatsInput>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub cards: Vec<DeckCardInput>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeckOwner {
    #[serde(default)]
    pub pseudo: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeckLegacyUser {
    #[serde(default)]
    pub username: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeckStatsInput {
    #[serde(default)]
    pub hero: Option<DeckHeroInput>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeckHeroInput {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub reference: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(rename = "hasCommunityImages", default)]
    pub has_community_images: Option<bool>,
    #[serde(rename = "imageVersion", default)]
    pub image_version: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DeckCardInput {
    #[serde(
        rename = "cardReference",
        default,
        deserialize_with = "deserialize_null_default"
    )]
    pub card_reference: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub quantity: u32,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
    #[serde(
        rename = "cardTypeReference",
        default,
        deserialize_with = "deserialize_null_default"
    )]
    pub card_type_reference: String,
    #[serde(rename = "mainCost", default)]
    pub main_cost: Option<i32>,
    #[serde(rename = "recallCost", default)]
    pub recall_cost: Option<i32>,
    #[serde(rename = "oceanPower", default)]
    pub ocean_power: Option<i32>,
    #[serde(rename = "mountainPower", default)]
    pub mountain_power: Option<i32>,
    #[serde(rename = "forestPower", default)]
    pub forest_power: Option<i32>,
    #[serde(rename = "hasCommunityImages", default)]
    pub has_community_images: Option<bool>,
    #[serde(rename = "imageVersion", default)]
    pub image_version: Option<u32>,
}

/// Echo effect field on Unique card data: can be a single localized string or a list of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum EchoEffectField {
    Single(LocalizedText),
    List(Vec<LocalizedText>),
}

impl Default for EchoEffectField {
    fn default() -> Self {
        Self::Single(LocalizedText::default())
    }
}

impl EchoEffectField {
    /// Join non-empty resolved echo effects with `"  "` (matching `deckUniqueEcho`).
    pub fn resolve(&self, lang: &str) -> String {
        match self {
            Self::Single(v) => v.resolve(lang),
            Self::List(list) => list
                .iter()
                .map(|v| v.resolve(lang))
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("  "),
        }
    }
}

/// Unique card metadata matching the shape consumed by `unique-card.php`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UniqueCardData {
    pub reference: String,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: LocalizedText,
    #[serde(default)]
    pub faction: Option<UniqueFactionInfo>,
    #[serde(rename = "cardType", default)]
    pub card_type: Option<UniqueNamedField>,
    #[serde(
        rename = "cardSubTypes",
        default,
        deserialize_with = "deserialize_null_default"
    )]
    pub card_sub_types: Vec<UniqueNamedField>,
    #[serde(rename = "mainCost", default)]
    pub main_cost: Option<i32>,
    #[serde(rename = "recallCost", default)]
    pub recall_cost: Option<i32>,
    #[serde(rename = "forestPower", default)]
    pub forest_power: Option<i32>,
    #[serde(rename = "mountainPower", default)]
    pub mountain_power: Option<i32>,
    #[serde(rename = "oceanPower", default)]
    pub ocean_power: Option<i32>,
    #[serde(rename = "displayPowers", default)]
    pub display_powers: Option<UniqueDisplayPowers>,
    #[serde(rename = "mainEffect", default)]
    pub main_effect: Option<LocalizedText>,
    #[serde(rename = "echoEffect", default)]
    pub echo_effect: Option<EchoEffectField>,
    #[serde(rename = "collectorNumberFormatedId", default)]
    pub collector_number_formatted_id: Option<String>,
    #[serde(default)]
    pub set: Option<UniqueSetInfo>,
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub artists: Vec<UniqueArtistInfo>,
    #[serde(rename = "hasCommunityImages", default)]
    pub has_community_images: Option<bool>,
    #[serde(rename = "imageVersion", default)]
    pub image_version: Option<u32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UniqueFactionInfo {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub code: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UniqueNamedField {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: LocalizedText,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UniqueDisplayPowers {
    #[serde(default)]
    pub forest: Option<i32>,
    #[serde(default)]
    pub mountain: Option<i32>,
    #[serde(default)]
    pub ocean: Option<i32>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UniqueSetInfo {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub code: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UniqueArtistInfo {
    #[serde(default, deserialize_with = "deserialize_null_default")]
    pub name: String,
}

/// Output of a deck preview render.
#[derive(Debug, Clone)]
pub struct RenderOutput {
    /// Encoded JPEG bytes (`2400x1260`).
    pub jpeg: Vec<u8>,
    /// `true` when all card images and unique card data/art resolved cleanly; `false` when
    /// placeholders or fallbacks were used (callers should avoid caching incomplete images).
    pub complete: bool,
}

/// Pre-fetched external bytes and unique card data passed into the synchronous renderer.
#[derive(Debug, Clone, Default)]
pub struct FetchedResources {
    /// Card image URL mapped by card reference (matching language or English fallback).
    pub card_urls: HashMap<String, String>,
    /// Hero portrait banner URL (if resolved).
    pub hero_banner_url: Option<String>,
    /// Raw image bytes keyed by URL (covers card images, hero banner, and unique artwork).
    pub images_by_url: HashMap<String, Vec<u8>>,
    /// Unique card metadata keyed by card reference.
    pub unique_faces: HashMap<String, UniqueCardData>,
    /// Ordered artwork URLs per unique card reference.
    pub unique_art_urls: HashMap<String, Vec<String>>,
    /// Whether all requested unique cards were successfully resolved by the provider.
    pub all_uniques_resolved: bool,
}
