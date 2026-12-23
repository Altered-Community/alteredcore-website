//! Client of [SearchApi](https://github.com/Altered-Re-Union/SearchApi), the card search service
//! (`UNIQUES_API_URL`). Browsers call it directly; the server only needs it to describe cards it
//! already knows the reference of.

use std::collections::BTreeMap;
use std::time::Duration;

use futures_util::stream::{self, StreamExt, TryStreamExt};
use serde::Deserialize;

/// Largest page of `POST /api/v2/search`. A reference matches one card at most, so a request with
/// that many references is answered in one page.
const MAX_REFS_PER_REQUEST: usize = 200;
const MAX_CONCURRENT_REQUESTS: usize = 6;
const TIMEOUT: Duration = Duration::from_secs(15);

/// The fields of SearchApi's `CardV2` that the website reads.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCard {
    pub reference: String,
    pub name: Localized,
    #[serde(default)]
    pub artist: String,
    pub set: SearchCardSet,
    #[serde(default)]
    pub card_sub_types: Vec<SearchCardLabel>,
    pub main_cost: Option<u8>,
    pub recall_cost: Option<u8>,
    pub forest_power: Option<u8>,
    pub mountain_power: Option<u8>,
    pub ocean_power: Option<u8>,
    pub faction: SearchCardFaction,
    #[serde(default)]
    pub main_effect: Localized,
    #[serde(default)]
    pub echo_effect: Localized,
    pub collector_number: Option<String>,
    pub card_type: Option<SearchCardLabel>,
    pub rarity: Option<SearchCardRarity>,
    pub is_banned: Option<bool>,
    pub is_errated: Option<bool>,
    pub is_suspended: Option<bool>,
    pub legal_formats: Option<Vec<String>>,
    #[serde(default)]
    pub has_community_images: bool,
    #[serde(default)]
    pub image_version: u32,
}

/// Text by locale (`en_US`, `fr_FR`…).
pub type Localized = BTreeMap<String, String>;

#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardSet {
    pub reference: String,
    pub name: String,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardFaction {
    pub code: String,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardRarity {
    pub reference: String,
    pub name: String,
}

/// A card type or subtype.
#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardLabel {
    pub reference: String,
    #[serde(default)]
    pub name: Localized,
}

#[derive(Deserialize)]
struct SearchPage {
    cards: Vec<SearchCard>,
}

#[derive(Debug, Clone)]
pub struct SearchClient {
    http: reqwest::Client,
    search_url: String,
}

impl SearchClient {
    pub fn new(http: reqwest::Client, base_url: &str) -> Self {
        Self {
            http,
            search_url: format!("{}/api/v2/search", base_url.trim().trim_end_matches('/')),
        }
    }

    /// The cards among `refs` that match `filters`, which are parameters of `/api/v2/search`.
    /// Unknown references are left out.
    pub async fn cards_by_refs(
        &self,
        refs: &[String],
        filters: &[(String, String)],
    ) -> reqwest::Result<Vec<SearchCard>> {
        // Built first: a stream over borrowed chunks would not be `Send` for every lifetime.
        let requests: Vec<_> = refs
            .chunks(MAX_REFS_PER_REQUEST)
            .map(|chunk| self.request(chunk, filters))
            .collect();
        let pages: Vec<SearchPage> = stream::iter(requests)
            .map(|request| async move { request.send().await?.error_for_status()?.json().await })
            .buffered(MAX_CONCURRENT_REQUESTS)
            .try_collect()
            .await?;
        Ok(pages.into_iter().flat_map(|page| page.cards).collect())
    }

    fn request(&self, refs: &[String], filters: &[(String, String)]) -> reqwest::RequestBuilder {
        let limit = MAX_REFS_PER_REQUEST.to_string();
        let form: Vec<(&str, &str)> = std::iter::once(("limit", limit.as_str()))
            .chain(refs.iter().map(|r| ("ref[]", r.as_str())))
            .chain(filters.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .collect();
        self.http.post(&self.search_url).timeout(TIMEOUT).form(&form)
    }
}
