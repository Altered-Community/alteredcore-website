//! Altered TCG 3600×1890 deck preview JPEG renderer, Unique card face renderer, QR code matrix
//! generator, pluggable art loader, and atomic on-disk cache.
//!
//! Faithful pure-Rust port of `features/cards/includes/deck-preview/{image,unique-card,qr-code,preview}.php`.

pub mod cache;
pub mod canvas;
pub mod catalog;
pub mod cdn;
pub mod error;
pub mod fonts;
pub mod layout;
pub mod loader;
pub mod model;
pub mod qr;
pub mod render;
pub mod ssrf;
pub mod unique_card;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

pub use cache::{
    DEFAULT_CACHE_TTL_SECS, DeckImageCache, DeckImageCacheKey, cache_filename, cache_prefix,
};
pub use catalog::{
    Catalog, DECK_IMAGE_VERSION, DEFAULT_ACCENT_HEX, DeckImageLabels, DeckPreviewMeta,
    FactionEntry, deck_preview_author, deck_preview_by_line, deck_preview_colors,
    deck_preview_description, deck_preview_faction, deck_preview_format_name, deck_preview_lang,
    deck_preview_meta, deck_preview_valid_id, deck_preview_version,
};
pub use cdn::{
    CardRef, CdnConfig, CollectedCardMeta, DECK_IMAGE_GUEST_MAX_COPIES,
    DECK_IMAGE_GUEST_MAX_REFS, DECK_IMAGE_GUEST_MAX_UNIQUES, DECK_IMAGE_REF_MAX_LEN,
    DEFAULT_CDN_URL, card_image_url, collect_card_meta, hero_banner_url, hero_portrait_ref,
    is_unique_ref, parse_guest_deck, unique_art_urls,
};
pub use error::DeckImageError;
pub use fonts::FontSet;
pub use layout::{
    BiomePower, CardStack, CostBucket, DECK_IMAGE_BANNER, DECK_IMAGE_FADE, DECK_IMAGE_HEIGHT,
    DECK_IMAGE_PAD, DECK_IMAGE_RATIO, DECK_IMAGE_SCALE, DECK_IMAGE_STACK, DECK_IMAGE_UNIQUE,
    DECK_IMAGE_WIDTH, DeckStats, GridLayout, OUTPUT_HEIGHT, OUTPUT_WIDTH, SectionSpec,
    balanced_splits, build_stacks, compute_layout, compute_stats, compute_uniques_split,
    ellipsis_text, fit_title, type_group, word_splits, wrap_text,
};
pub use loader::{
    DEFAULT_HTTP_TIMEOUT_SECS, DEFAULT_MAX_CONCURRENCY, DEFAULT_MAX_IMAGE_BYTES, HttpImageLoader,
    HttpImageLoaderConfig, ImageLoader, MemoryImageLoader, MemoryUniqueProvider, NoopImageLoader,
    NoopUniqueProvider, UniqueCardProvider, encode_solid_png,
};
pub use model::{
    CardImageMeta, DeckCardInput, DeckHeroInput, DeckInput, DeckLegacyUser, DeckOwner,
    DeckStatsInput, EchoEffectField, FetchedResources, LocalizedText, RenderOutput,
    UniqueArtistInfo, UniqueCardData, UniqueDisplayPowers, UniqueFactionInfo, UniqueNamedField,
    UniqueSetInfo,
};
pub use qr::{QrMatrix, generate_qr_matrix};
pub use render::{
    AssetPaths, DECK_IMAGE_JPEG_QUALITY, RenderAssets, render_deck_canvas, render_deck_jpeg,
};
pub use ssrf::{is_disallowed_hostname, is_public_ip, validate_fetch_url};
pub use unique_card::{
    BiomeVariant, DECK_UNIQUE_EXTRA_LINE_CHARS, DECK_UNIQUE_H, DECK_UNIQUE_LONG_LINES,
    DECK_UNIQUE_W, EffectPart, TextStyle, UniqueCardAssets, UniqueFrame, biome_variants,
    echo_font_px, is_underlined_keyword, main_font_px, parse_unique_lines, printed_length,
    render_unique_card, select_unique_frame,
};

/// Thread-safe (`Send + Sync`), Tokio-friendly deck preview renderer combining async external
/// asset fetching, `spawn_blocking` CPU rasterization, and optional atomic disk caching.
#[derive(Debug, Clone)]
pub struct DeckImageRenderer {
    assets: Arc<RenderAssets>,
}

/// Parameters for [`DeckImageRenderer::render_or_cached`].
pub struct RenderOrCachedRequest<'a> {
    pub cache: &'a DeckImageCache,
    pub deck: &'a DeckInput,
    pub lang: &'a str,
    pub site_url: &'a str,
    pub base_url: &'a str,
    pub allow_cache: bool,
    pub image_loader: &'a dyn ImageLoader,
    pub unique_provider: Option<&'a dyn UniqueCardProvider>,
}

impl DeckImageRenderer {
    /// Creates a renderer sharing the pre-loaded [`RenderAssets`].
    pub fn new(assets: RenderAssets) -> Self {
        Self {
            assets: Arc::new(assets),
        }
    }

    /// Creates a renderer from an already-`Arc`-wrapped [`RenderAssets`].
    pub fn from_arc(assets: Arc<RenderAssets>) -> Self {
        Self { assets }
    }

    /// Loads all fonts, catalog, and local raster assets from [`AssetPaths`].
    pub fn from_paths(paths: &AssetPaths, cdn: CdnConfig) -> Result<Self, DeckImageError> {
        Ok(Self::new(RenderAssets::from_paths(paths, cdn)?))
    }

    pub fn assets(&self) -> &RenderAssets {
        &self.assets
    }

    /// Fetches all required remote card images, hero portrait, and Unique card data/art for `deck`,
    /// mirroring the fallback chains in `deckImageRender()` (including English fallback for
    /// non-English card images and tiered Unique art fallback).
    pub async fn fetch_resources(
        &self,
        deck: &DeckInput,
        lang: &str,
        image_loader: &dyn ImageLoader,
        unique_provider: Option<&dyn UniqueCardProvider>,
    ) -> FetchedResources {
        let lang = deck_preview_lang(lang);
        let stacks = build_stacks(deck);
        let hero_ref = deck
            .stats
            .as_ref()
            .and_then(|s| s.hero.as_ref())
            .map(|h| h.reference.trim())
            .unwrap_or("");

        let collected = collect_card_meta(deck);
        let mut card_meta = collected.card_meta;
        let explicit_meta_refs = collected.explicit_meta_refs;

        let mut refs: Vec<String> = Vec::new();
        let mut seen_refs: HashSet<String> = HashSet::new();
        if !hero_ref.is_empty() && seen_refs.insert(hero_ref.to_owned()) {
            refs.push(hero_ref.to_owned());
        }
        for stack in &stacks {
            for r in &stack.refs {
                if seen_refs.insert(r.clone()) {
                    refs.push(r.clone());
                }
            }
        }

        // Hydrate community image metadata for non-unique refs + hero when not explicitly supplied.
        let missing_meta_refs: Vec<String> = refs
            .iter()
            .filter(|r| {
                !explicit_meta_refs.contains(&r.trim().to_ascii_uppercase()) && !is_unique_ref(r)
            })
            .cloned()
            .collect();
        let unique_refs: Vec<String> = refs.iter().filter(|r| is_unique_ref(r)).cloned().collect();

        // Coalesce non-unique image metadata and Unique face hydration into one upstream batch.
        if let Some(provider) = unique_provider {
            let mut prefetch_refs = missing_meta_refs.clone();
            if self.assets.unique_rendering_available() {
                prefetch_refs.extend(unique_refs.iter().cloned());
            }
            if !prefetch_refs.is_empty() {
                provider.prefetch_cards(&prefetch_refs, lang).await;
            }
        }

        if !missing_meta_refs.is_empty()
            && let Some(provider) = unique_provider
        {
            let hydrated = provider.fetch_card_meta(&missing_meta_refs, lang).await;
            for (k, v) in hydrated {
                card_meta.insert(k.trim().to_ascii_uppercase(), v);
            }
        }

        let mut card_urls: HashMap<String, String> = HashMap::new();
        for r in &refs {
            let meta = card_meta
                .get(&r.trim().to_ascii_uppercase())
                .copied()
                .unwrap_or_default();
            let url = card_image_url(
                r,
                lang,
                meta.has_community_images,
                meta.image_version,
                &self.assets.cdn,
            );
            if !url.is_empty() {
                card_urls.insert(r.clone(), url);
            }
        }

        let hero_meta = card_meta
            .get(&hero_ref.to_ascii_uppercase())
            .copied()
            .unwrap_or_default();
        let hero_banner = hero_banner_url(
            hero_ref,
            hero_meta.has_community_images,
            hero_meta.image_version,
            &self.assets.cdn,
        );
        let hero_banner_url = (!hero_banner.is_empty()).then_some(hero_banner);

        let mut primary_urls: Vec<String> = card_urls.values().cloned().collect();
        if let Some(ref hb) = hero_banner_url {
            primary_urls.push(hb.clone());
        }
        let mut images_by_url = image_loader.fetch_images(&primary_urls).await;

        // Fallback to English card images for missing non-English cards.
        if lang != "en" {
            let missing: Vec<String> = refs
                .iter()
                .filter(|r| {
                    card_urls
                        .get(*r)
                        .is_some_and(|u| !images_by_url.contains_key(u))
                })
                .cloned()
                .collect();
            if !missing.is_empty() {
                let mut fallback_urls = Vec::new();
                for r in &missing {
                    let meta = card_meta
                        .get(&r.trim().to_ascii_uppercase())
                        .copied()
                        .unwrap_or_default();
                    let en_url = card_image_url(
                        r,
                        "en",
                        meta.has_community_images,
                        meta.image_version,
                        &self.assets.cdn,
                    );
                    if !en_url.is_empty() {
                        fallback_urls.push(en_url.clone());
                        card_urls.insert(r.clone(), en_url);
                    }
                }
                if !fallback_urls.is_empty() {
                    images_by_url.extend(image_loader.fetch_images(&fallback_urls).await);
                }
            }
        }

        // Unique card faces & tiered artwork fetching (only fetch fallback tiers when primary fails).
        let unique_lang = if lang == "fr" { "fr" } else { "en" };
        let mut unique_faces: HashMap<String, UniqueCardData> = HashMap::new();
        let mut unique_art_urls: HashMap<String, Vec<String>> = HashMap::new();

        if !unique_refs.is_empty()
            && self.assets.unique_rendering_available()
            && let Some(provider) = unique_provider
        {
            unique_faces = provider.fetch_uniques(&unique_refs, unique_lang).await;
            let mut max_tier = 0usize;
            for (r, card) in &unique_faces {
                let ref_key = r.trim().to_ascii_uppercase();
                let u_has_comm = card.has_community_images.unwrap_or_else(|| {
                    card_meta
                        .get(&ref_key)
                        .is_some_and(|m| m.has_community_images)
                });
                let u_ver = card.image_version.unwrap_or_else(|| {
                    card_meta.get(&ref_key).map_or(0, |m| m.image_version)
                });
                let frame = select_unique_frame(card, unique_lang);
                let list =
                    cdn::unique_art_urls(r, frame.as_str(), u_ver, u_has_comm, &self.assets.cdn);
                max_tier = max_tier.max(list.len());
                unique_art_urls.insert(r.clone(), list);
            }

            let mut pending: Vec<String> = unique_art_urls.keys().cloned().collect();
            for tier in 0..max_tier {
                if pending.is_empty() {
                    break;
                }
                let batch: Vec<String> = pending
                    .iter()
                    .filter_map(|r| unique_art_urls.get(r).and_then(|l| l.get(tier)).cloned())
                    .collect();
                if !batch.is_empty() {
                    images_by_url.extend(image_loader.fetch_images(&batch).await);
                }
                pending.retain(|r| {
                    unique_art_urls
                        .get(r)
                        .and_then(|l| l.get(tier))
                        .is_none_or(|u| !images_by_url.contains_key(u))
                });
            }
        }

        let all_uniques_resolved =
            !self.assets.unique_rendering_available() || unique_faces.len() == unique_refs.len();

        FetchedResources {
            card_urls,
            hero_banner_url,
            images_by_url,
            unique_faces,
            unique_art_urls,
            all_uniques_resolved,
        }
    }

    /// Synchronous CPU-only JPEG render using already-fetched resources.
    pub fn render_jpeg_sync(
        &self,
        deck: &DeckInput,
        lang: &str,
        deck_url: &str,
        fetched: &FetchedResources,
    ) -> Result<RenderOutput, DeckImageError> {
        let lang = deck_preview_lang(lang);
        render_deck_jpeg(deck, lang, deck_url, fetched, &self.assets)
    }

    /// End-to-end async deck render: fetches external art & unique card data asynchronously,
    /// then performs CPU-bound rasterization + JPEG encoding inside `tokio::task::spawn_blocking`.
    pub async fn render_deck(
        &self,
        deck: &DeckInput,
        lang: &str,
        deck_url: &str,
        image_loader: &dyn ImageLoader,
        unique_provider: Option<&dyn UniqueCardProvider>,
    ) -> Result<RenderOutput, DeckImageError> {
        let lang = deck_preview_lang(lang).to_owned();
        let fetched = self
            .fetch_resources(deck, &lang, image_loader, unique_provider)
            .await;

        let assets = Arc::clone(&self.assets);
        let deck_owned = deck.clone();
        let deck_url_owned = deck_url.to_owned();

        tokio::task::spawn_blocking(move || {
            render_deck_jpeg(&deck_owned, &lang, &deck_url_owned, &fetched, &assets)
        })
        .await
        .map_err(|e| DeckImageError::RenderTaskJoin(e.to_string()))?
    }

    /// Cached async render matching `deckImageFile()` semantics:
    /// - When `req.allow_cache` is `true` and the deck has a valid UUID + positive TTL:
    ///   serves from fresh disk cache, coalesces concurrent renders per version, writes atomically
    ///   ONLY when `output.complete == true`, removes old versions, and runs bounded stale sweep.
    /// - Private/guest decks (`allow_cache = false`) or incomplete renders are never persisted.
    pub async fn render_or_cached(
        &self,
        req: RenderOrCachedRequest<'_>,
    ) -> Result<RenderOutput, DeckImageError> {
        let RenderOrCachedRequest {
            cache,
            deck,
            lang,
            site_url,
            base_url,
            allow_cache,
            image_loader,
            unique_provider,
        } = req;
        let lang = deck_preview_lang(lang);
        let id = deck.id.as_deref().unwrap_or("");
        let has_valid_id = deck_preview_valid_id(id);
        let deck_url = if !site_url.is_empty() && has_valid_id {
            let origin = site_url.trim_end_matches('/');
            let base = base_url.trim_end_matches('/');
            format!("{origin}{base}/pages/deck?id={id}")
        } else {
            String::new()
        };

        if !allow_cache || !has_valid_id || cache.ttl().is_zero() {
            return self
                .render_deck(deck, lang, &deck_url, image_loader, unique_provider)
                .await;
        }

        let version = deck_preview_version(deck);
        let key = DeckImageCacheKey::new(id, lang, version, site_url);

        if let Some(bytes) = cache.read_fresh_async(&key).await {
            return Ok(RenderOutput {
                jpeg: bytes,
                complete: true,
            });
        }

        let lock = cache.key_lock(&key);
        let _guard = lock.lock().await;

        // Re-check after acquiring per-key lock (singleflight coalescing).
        if let Some(bytes) = cache.revalidate_and_read_async(&key).await {
            cache.purge_stale_async(20).await;
            return Ok(RenderOutput {
                jpeg: bytes,
                complete: true,
            });
        }

        let output = self
            .render_deck(deck, lang, &deck_url, image_loader, unique_provider)
            .await?;

        if output.complete {
            let _ = cache.write_atomic_async(&key, output.jpeg.clone()).await;
            cache.purge_stale_async(20).await;
        }

        Ok(output)
    }
}
