use crate::canvas::{Canvas, decode_image_bytes, gd_alpha_to_u8, make_cover_thumb};
use crate::catalog::{
    Catalog, deck_preview_by_line, deck_preview_colors, deck_preview_description, parse_hex_rgb,
};
use crate::cdn::CdnConfig;
use crate::error::DeckImageError;
use crate::fonts::{FontSet, measure_layout_box};
use crate::layout::{
    CardStack, DECK_IMAGE_BANNER, DECK_IMAGE_FADE, DECK_IMAGE_HEIGHT, DECK_IMAGE_PAD,
    DECK_IMAGE_SCALE, DECK_IMAGE_WIDTH, GridLayout, OUTPUT_HEIGHT, OUTPUT_WIDTH, SectionSpec,
    build_stacks, compute_layout, compute_stats, compute_uniques_split, ellipsis_text, fit_title,
    wrap_text,
};
use crate::model::{DeckInput, FetchedResources, RenderOutput};
use crate::qr::generate_qr_matrix;
use crate::unique_card::{UniqueCardAssets, render_unique_card};
use ab_glyph::FontArc;
use image::RgbaImage;
use image::imageops::{self, FilterType};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

/// Default JPEG output quality matching PHP `DECK_IMAGE_JPEG_QUALITY = 92`.
pub const DECK_IMAGE_JPEG_QUALITY: u8 = 92;

/// Configurable filesystem paths for site fonts, card assets, and `altered.json`.
#[derive(Debug, Clone)]
pub struct AssetPaths {
    /// Directory containing site TTF fonts (`Tiller-Bold.ttf`, `HapticPro-*.ttf`, or Figtree fallback).
    pub site_fonts_dir: PathBuf,
    /// Directory containing `assets/card-renderer/` (official frames & fonts).
    pub renderer_assets_dir: Option<PathBuf>,
    /// Directory containing `features/cards/assets/` (`biome/{O,M,F}.webp`, `gems/{C,R,E,U}.png`, and `deck-image/{biomes,logos}`).
    pub cards_assets_dir: Option<PathBuf>,
    /// Optional path to `altered.json` (defaults to built-in catalog when `None` or missing).
    pub altered_json_path: Option<PathBuf>,
}

impl AssetPaths {
    /// Derives standard paths from an `alteredcore-website` repository root directory.
    pub fn from_site_root(site_root: impl AsRef<Path>) -> Self {
        let root = site_root.as_ref();
        Self {
            site_fonts_dir: root.join("assets").join("font"),
            renderer_assets_dir: Some(root.join("assets").join("card-renderer")),
            cards_assets_dir: Some(root.join("features").join("cards").join("assets")),
            altered_json_path: Some(
                root.join("features")
                    .join("cards")
                    .join("data")
                    .join("altered.json"),
            ),
        }
    }
}

/// Immutable, `Send + Sync` bundle of pre-loaded fonts, catalog metadata, CDN config, and local
/// raster assets shared across all concurrent deck renders.
#[derive(Debug, Clone)]
pub struct RenderAssets {
    pub catalog: Catalog,
    pub cdn: CdnConfig,
    pub fonts: FontSet,
    /// Banner biome icons (`'O'`, `'M'`, `'F'`) from `features/cards/assets/biome/{O,M,F}.webp`.
    pub banner_biomes: HashMap<char, RgbaImage>,
    /// Banner rarity gem icons (`'C'`, `'R'`, `'E'`, `'U'`) from `features/cards/assets/gems/{C,R,E,U}.png`.
    pub rarity_gems: HashMap<char, RgbaImage>,
    /// Unique card frames, biome badges, and set logos.
    pub unique_assets: UniqueCardAssets,
}

impl RenderAssets {
    /// Builds `RenderAssets` purely from in-memory components (no disk access required).
    pub fn new(fonts: FontSet, catalog: Catalog, cdn: CdnConfig) -> Self {
        Self {
            catalog,
            cdn,
            fonts,
            banner_biomes: HashMap::new(),
            rarity_gems: HashMap::new(),
            unique_assets: UniqueCardAssets::default(),
        }
    }

    /// Loads fonts, `altered.json` catalog, banner biome/gem icons, and Unique card assets from disk.
    pub fn from_paths(paths: &AssetPaths, cdn: CdnConfig) -> Result<Self, DeckImageError> {
        let unique_fonts_dir = paths
            .renderer_assets_dir
            .as_ref()
            .map(|d| d.join("fonts"))
            .filter(|d| d.is_dir())
            .or_else(|| {
                paths
                    .cards_assets_dir
                    .as_ref()
                    .map(|d| d.join("deck-image").join("fonts"))
            });
        let fonts = FontSet::from_dirs(&paths.site_fonts_dir, unique_fonts_dir.as_deref())?;

        let catalog = match paths.altered_json_path.as_deref() {
            Some(p) if p.is_file() => Catalog::from_altered_json_file(p)?,
            _ => Catalog::default(),
        };

        let mut banner_biomes = HashMap::new();
        let mut rarity_gems = HashMap::new();
        let mut unique_assets = UniqueCardAssets::default();
        if let Some(cards_dir) = paths.cards_assets_dir.as_deref() {
            for biome in ['O', 'M', 'F'] {
                let icon_path = cards_dir.join("biome").join(format!("{biome}.webp"));
                if let Ok(bytes) = std::fs::read(&icon_path)
                    && let Some(img) = decode_image_bytes(&bytes)
                {
                    banner_biomes.insert(biome, img);
                }
            }
            for gem in ['C', 'R', 'E', 'U'] {
                let gem_path = cards_dir.join("gems").join(format!("{gem}.png"));
                if let Ok(bytes) = std::fs::read(&gem_path)
                    && let Some(img) = decode_image_bytes(&bytes)
                {
                    rarity_gems.insert(gem, img);
                }
            }
            unique_assets = UniqueCardAssets::load_with_renderer_dir(
                &cards_dir.join("deck-image"),
                paths.renderer_assets_dir.as_deref(),
            );
        }

        Ok(Self {
            catalog,
            cdn,
            fonts,
            banner_biomes,
            rarity_gems,
            unique_assets,
        })
    }

    /// True when Unique card frames and icon/circled fonts are loaded (matches `deckUniqueAvailable`).
    pub fn unique_rendering_available(&self) -> bool {
        self.fonts.has_unique_fonts() && self.unique_assets.has_frames()
    }
}

/// Converts logical layout units (`1200x630`) to output canvas pixels (`3600x1890`).
#[inline]
fn k(v: f32) -> f32 {
    (v * DECK_IMAGE_SCALE as f32).round()
}

#[inline]
fn k_i32(v: f32) -> i32 {
    (v * DECK_IMAGE_SCALE as f32).round() as i32
}

use crate::catalog::DeckImageLabels;
use crate::layout::{CostBucket, DeckStats};

struct Palette {
    white: [u8; 4],
    soft: [u8; 4],
    gold: [u8; 4],
    ink: [u8; 4],
    line: [u8; 4],
}

impl Palette {
    fn default_theme() -> Self {
        Self {
            white: [255, 255, 255, 255],
            soft: [255, 255, 255, gd_alpha_to_u8(34)],
            gold: [0xe8, 0xb4, 0x5a, 255],
            ink: [0x3b, 0x33, 0x40, 255],
            line: [0xe6, 0xdf, 0xe4, 255],
        }
    }
}

struct DrawCtx<'a> {
    assets: &'a RenderAssets,
    fetched: &'a FetchedResources,
    labels: &'a DeckImageLabels,
    palette: Palette,
    lang: &'a str,
    unique_lang: &'a str,
}

struct Rect {
    x: f32,
    y: f32,
    w: f32,
    h: f32,
}

struct SectionGridLayout {
    top0: i32,
    area_h: i32,
    label_h: i32,
    sep: i32,
}

struct RenderSection<'a> {
    label: String,
    stacks: Vec<&'a CardStack>,
    min_w: f64,
}

struct SectionBox<'a> {
    sections: Vec<RenderSection<'a>>,
    grid: GridLayout,
    x0: i32,
    box_w: i32,
}

fn draw_text_top(
    canvas: &mut Canvas,
    font: &FontArc,
    px: f32,
    x: f32,
    top: f32,
    color: [u8; 4],
    text: &str,
) -> f32 {
    let scale_f = DECK_IMAGE_SCALE as f32;
    let cap = measure_layout_box(font, px, scale_f, "H").ascent;
    canvas.draw_text_baseline(font, px * scale_f, k(x), k(top + cap), color, text);
    top + cap
}

fn draw_rect_inclusive(
    canvas: &mut Canvas,
    x1: f32,
    y1: f32,
    x2: f32,
    y2: f32,
    color: [u8; 4],
) {
    let px1 = k(x1);
    let py1 = k(y1);
    let px2 = k(x2 + 1.0);
    let py2 = k(y2 + 1.0);
    canvas.fill_rect(px1, py1, (px2 - px1).max(1.0), (py2 - py1).max(1.0), color);
}

/// Decode a card's full-size image lazily (Unique face or CDN card image), updating `complete`.
fn load_card_source(
    dctx: &DrawCtx<'_>,
    reference: &str,
    complete: &mut bool,
) -> Option<RgbaImage> {
    if let Some(unique_data) = dctx.fetched.unique_faces.get(reference) {
        let art = dctx.fetched.unique_art_urls.get(reference).and_then(|urls| {
            urls.iter()
                .find_map(|u| dctx.fetched.images_by_url.get(u).and_then(|b| decode_image_bytes(b)))
        });
        if art.is_none() {
            *complete = false;
        }
        return render_unique_card(
            unique_data,
            art.as_ref(),
            dctx.unique_lang,
            &dctx.assets.fonts,
            &dctx.assets.unique_assets,
        )
        .ok();
    }
    let img = dctx
        .fetched
        .card_urls
        .get(reference)
        .and_then(|u| dctx.fetched.images_by_url.get(u))
        .and_then(|b| decode_image_bytes(b));
    if img.is_none() {
        *complete = false;
    }
    img
}

/// Draws the right-hand total biome power column and optional divider inside the top banner.
fn draw_banner_power(
    canvas: &mut Canvas,
    bx: f32,
    banner_y_shift: f32,
    stats: &DeckStats,
    dctx: &DrawCtx<'_>,
) {
    let Some(power) = stats.power else {
        return;
    };
    let scale_f = DECK_IMAGE_SCALE as f32;
    let f_body = &dctx.assets.fonts.regular;
    let f_bold = &dctx.assets.fonts.bold;
    let palette = &dctx.palette;
    draw_text_top(
        canvas,
        f_bold,
        11.0,
        bx,
        20.0 + banner_y_shift,
        palette.soft,
        &dctx.labels.power.to_uppercase(),
    );
    let mut by = 40.0_f32 + banner_y_shift;
    for (biome_char, biome_label) in &dctx.labels.biomes {
        if let Some(icon) = dctx.assets.banner_biomes.get(biome_char) {
            let icon_px = k(22.0) as u32;
            let resized = imageops::resize(icon, icon_px, icon_px, FilterType::CatmullRom);
            canvas.blend_rgba_image(&resized, k_i32(bx), k_i32(by));
        }
        draw_text_top(canvas, f_body, 14.0, bx + 30.0, by + 6.0, palette.white, biome_label);
        let value = power.get(*biome_char).to_string();
        let val_w = measure_layout_box(f_bold, 17.0, scale_f, &value).width;
        draw_text_top(
            canvas,
            f_bold,
            17.0,
            bx + 160.0 - val_w,
            by + 4.0,
            palette.white,
            &value,
        );
        by += 28.0;
    }
    draw_rect_inclusive(
        canvas,
        bx - 22.0,
        22.0,
        bx - 22.0,
        (DECK_IMAGE_BANNER - 22) as f32,
        palette.soft,
    );
}

/// Draws the cost curve legend and paired hand/reserve bars inside the top banner.
fn draw_banner_curve(
    canvas: &mut Canvas,
    cx: f32,
    cw: f32,
    banner_y_shift: f32,
    curve: &[CostBucket],
    dctx: &DrawCtx<'_>,
) {
    let scale_f = DECK_IMAGE_SCALE as f32;
    let f_body = &dctx.assets.fonts.regular;
    let f_bold = &dctx.assets.fonts.bold;
    let palette = &dctx.palette;
    draw_text_top(
        canvas,
        f_bold,
        11.0,
        cx,
        20.0 + banner_y_shift,
        palette.soft,
        &dctx.labels.curve.to_uppercase(),
    );
    let mut lx = cx + cw;
    for (label, color) in [
        (&dctx.labels.reserve, palette.gold),
        (&dctx.labels.hand, palette.white),
    ] {
        lx -= measure_layout_box(f_body, 12.0, scale_f, label).width;
        draw_text_top(canvas, f_body, 12.0, lx, 20.0 + banner_y_shift, palette.white, label);
        lx -= 14.0;
        draw_rect_inclusive(
            canvas,
            lx,
            19.0 + banner_y_shift,
            lx + 8.0,
            27.0 + banner_y_shift,
            color,
        );
        lx -= 12.0;
    }

    let max_bucket = curve
        .iter()
        .map(|b| b.hand.max(b.reserve))
        .max()
        .unwrap_or(1)
        .max(1);
    let group_w = cw / (curve.len().max(1) as f32);
    let bar_w = ((group_w - 8.0) / 2.0).floor().clamp(2.0, 12.0);
    let base = 98.0_f32 + banner_y_shift;

    for (i, bucket) in curve.iter().enumerate() {
        let gx = (cx + (i as f32) * group_w + (group_w - 2.0 * bar_w - 2.0) / 2.0).round();
        for (n, color, dx) in [
            (bucket.hand, palette.white, 0.0_f32),
            (bucket.reserve, palette.gold, bar_w + 2.0),
        ] {
            if n == 0 {
                continue;
            }
            let bh = ((n as f32 / max_bucket as f32) * 46.0).round().max(2.0);
            draw_rect_inclusive(
                canvas,
                gx + dx,
                base - bh,
                gx + dx + bar_w - 1.0,
                base - 1.0,
                color,
            );
            let n_str = n.to_string();
            let nw = measure_layout_box(f_bold, 10.0, scale_f, &n_str).width;
            draw_text_top(
                canvas,
                f_bold,
                10.0,
                (gx + dx + (bar_w - nw) / 2.0).trunc(),
                base - bh - 11.0,
                palette.white,
                &n_str,
            );
        }
        let lw = measure_layout_box(f_bold, 12.0, scale_f, &bucket.label).width;
        draw_text_top(
            canvas,
            f_bold,
            12.0,
            (cx + (i as f32) * group_w + (group_w - lw) / 2.0).round(),
            base + 6.0,
            palette.soft,
            &bucket.label,
        );
    }
}

fn draw_rarity_pills(canvas: &mut Canvas, rect: Rect, rarities: &[u32; 4], dctx: &DrawCtx<'_>) {
    let scale_f = DECK_IMAGE_SCALE as f32;
    let f_bold = &dctx.assets.fonts.bold;
    let palette = &dctx.palette;
    let gem_h = 11.0_f32;
    let num_px = 13.0_f32;
    let num_cap = measure_layout_box(f_bold, num_px, scale_f, "0").ascent;
    let mut pill_pad_x = 7.0_f32;
    let icon_gap = 5.0_f32;
    let mut pill_gap = 6.0_f32;
    let mut items: Vec<(char, u32, String, f32, f32)> = Vec::with_capacity(4);
    let mut total_w = 0.0_f32;
    for (idx, gem_key) in ['C', 'R', 'E', 'U'].into_iter().enumerate() {
        let cnt = rarities[idx];
        let gem_w = dctx
            .assets
            .rarity_gems
            .get(&gem_key)
            .filter(|im| im.height() > 0)
            .map(|im| gem_h * (im.width() as f32) / (im.height() as f32))
            .unwrap_or(18.0);
        let num_str = cnt.to_string();
        let num_w = measure_layout_box(f_bold, num_px, scale_f, &num_str).width;
        let pw = pill_pad_x * 2.0 + gem_w + icon_gap + num_w;
        total_w += pw;
        items.push((gem_key, cnt, num_str, gem_w, pw));
    }
    total_w += pill_gap * 3.0;
    if total_w > rect.w {
        let shrink = ((total_w - rect.w) / 8.0).min(3.0);
        pill_pad_x = (pill_pad_x - shrink).max(4.0);
        pill_gap = (pill_gap - shrink).max(3.0);
        for item in &mut items {
            let num_w = measure_layout_box(f_bold, num_px, scale_f, &item.2).width;
            item.4 = pill_pad_x * 2.0 + item.3 + icon_gap + num_w;
        }
    }
    let mut rx = rect.x;
    for (gem_key, cnt, num_str, gem_w, pw) in items {
        let alpha = gd_alpha_to_u8(if cnt > 0 { 96 } else { 108 });
        canvas.fill_rounded_rect(k(rx), k(rect.y), k(pw), k(rect.h), k(6.0), [0, 0, 0, alpha]);
        let gx = rx + pill_pad_x;
        let gy = rect.y + (rect.h - gem_h) / 2.0;
        if let Some(gem_im) = dctx.assets.rarity_gems.get(&gem_key) {
            let tw_px = (k(gem_w) as u32).max(1);
            let th_px = (k(gem_h) as u32).max(1);
            let resized = imageops::resize(gem_im, tw_px, th_px, FilterType::CatmullRom);
            canvas.blend_rgba_image(&resized, k_i32(gx), k_i32(gy));
        }
        let nx = gx + gem_w + icon_gap;
        let ny = rect.y + (rect.h - num_cap) / 2.0;
        draw_text_top(
            canvas,
            f_bold,
            num_px,
            nx,
            ny,
            if cnt > 0 { palette.white } else { palette.soft },
            &num_str,
        );
        rx += pw + pill_gap;
    }
}

/// Draws the hero portrait fade and deck title, subtitle, type counts, and rarity pills.
fn draw_banner_identity(
    canvas: &mut Canvas,
    deck: &DeckInput,
    max_right_x: f32,
    panel_rgb: [u8; 3],
    stats: &DeckStats,
    dctx: &DrawCtx<'_>,
    complete: &mut bool,
) {
    let scale_f = DECK_IMAGE_SCALE as f32;
    let f_title = &dctx.assets.fonts.title;
    let f_body = &dctx.assets.fonts.regular;
    let f_bold = &dctx.assets.fonts.bold;
    let palette = &dctx.palette;

    let hero_ref = deck
        .stats
        .as_ref()
        .and_then(|s| s.hero.as_ref())
        .map(|h| h.reference.trim())
        .unwrap_or("");
    let mut hero_img = dctx
        .fetched
        .hero_banner_url
        .as_deref()
        .and_then(|u| dctx.fetched.images_by_url.get(u))
        .and_then(|b| decode_image_bytes(b));
    let mut region = [0.0_f32, 0.0, 1.0, 1.0];
    if hero_img.is_none() && !hero_ref.is_empty() {
        hero_img = load_card_source(dctx, hero_ref, complete);
        region = [0.05, 0.12, 0.9, 0.4];
    }

    let mut tx = DECK_IMAGE_PAD as f32;
    if let Some(hero) = hero_img {
        let art_w = ((DECK_IMAGE_BANNER as f32) * 640.0 / 227.0).round().min(372.0);
        let art = make_cover_thumb(
            &hero,
            k(art_w) as u32,
            k(DECK_IMAGE_BANNER as f32) as u32,
            0,
            region,
            false,
        );
        canvas.blend_rgba_image(&art, 0, 0);
        canvas.fill_horizontal_fade(
            k(art_w - DECK_IMAGE_FADE as f32),
            0.0,
            k(DECK_IMAGE_FADE as f32),
            k(DECK_IMAGE_BANNER as f32),
            panel_rgb,
        );
        tx = art_w - 24.0;
    }

    let tw = (max_right_x - tx).max(40.0);
    let title_upper = deck.name.trim().to_uppercase();
    let (mut title_size, title_lines) = fit_title(&title_upper, f64::from(tw), |sz, s| {
        f64::from(measure_layout_box(f_title, sz as f32, scale_f, s).width)
    });
    if title_lines.len() == 1 && title_size > 38 {
        title_size = 38;
    } else if title_lines.len() == 2 && title_size > 28 {
        title_size = 28;
    } else if title_lines.len() >= 3 && title_size > 20 {
        title_size = 20;
    }

    let desc = deck_preview_description(deck, dctx.lang, &dctx.assets.catalog);
    let by_line = deck_preview_by_line(deck, dctx.lang).unwrap_or_default();
    let sub = [desc, by_line]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");

    let mut type_parts = Vec::new();
    for (group, &n) in stats.types.iter().enumerate() {
        if n > 0 {
            let label = &dctx.labels.types[group][usize::from(n > 1)];
            type_parts.push(format!("{n} {label}"));
        }
    }
    let types_str = type_parts.join(" · ");
    let show_rarities = stats.rarities.iter().copied().sum::<u32>() > 0;
    let rarity_row_h = 21.0_f32;

    let mut sub_px = 16.0_f32;
    while sub_px > 13.0 && measure_layout_box(f_body, sub_px, scale_f, &sub).width > tw {
        sub_px -= 1.0;
    }
    let mut types_px = 15.0_f32;
    while types_px > 12.0 && measure_layout_box(f_bold, types_px, scale_f, &types_str).width > tw {
        types_px -= 1.0;
    }

    let title_cap = measure_layout_box(f_title, title_size as f32, scale_f, "H").ascent;
    let line_gap = (title_size as f32 * 0.28).round();
    let row_gap = if title_lines.len() >= 3 {
        7.0_f32
    } else if title_lines.len() == 2 {
        9.0_f32
    } else {
        10.0_f32
    };
    let sub_h = if !sub.is_empty() {
        row_gap + measure_layout_box(f_body, sub_px, scale_f, "H").ascent
    } else {
        0.0
    };
    let types_h = if !types_str.is_empty() {
        row_gap + measure_layout_box(f_bold, types_px, scale_f, "H").ascent
    } else {
        0.0
    };
    let rarities_h = if show_rarities {
        row_gap + rarity_row_h
    } else {
        0.0
    };
    let block_h = (title_lines.len() as f32) * title_cap
        + (title_lines.len().saturating_sub(1) as f32) * line_gap
        + sub_h
        + types_h
        + rarities_h;

    let mut y = (DECK_IMAGE_BANNER as f32 - block_h) / 2.0 - line_gap;
    for line_text in &title_lines {
        y = draw_text_top(
            canvas,
            f_title,
            title_size as f32,
            tx,
            y + line_gap,
            palette.white,
            line_text,
        );
    }
    if !sub.is_empty() {
        let sub_fit = ellipsis_text(f64::from(sub_px), &sub, f64::from(tw), |sz, s| {
            f64::from(measure_layout_box(f_body, sz as f32, scale_f, s).width)
        });
        y = draw_text_top(canvas, f_body, sub_px, tx, y + row_gap, palette.soft, &sub_fit);
    }
    if !types_str.is_empty() {
        let types_fit = ellipsis_text(f64::from(types_px), &types_str, f64::from(tw), |sz, s| {
            f64::from(measure_layout_box(f_bold, sz as f32, scale_f, s).width)
        });
        y = draw_text_top(canvas, f_bold, types_px, tx, y + row_gap, palette.white, &types_fit);
    }
    if show_rarities {
        draw_rarity_pills(
            canvas,
            Rect {
                x: tx,
                y: y + row_gap,
                w: tw,
                h: rarity_row_h,
            },
            &stats.rarities,
            dctx,
        );
    }
}

fn make_section<'a>(f_bold: &FontArc, list: Vec<&'a CardStack>, label: String) -> RenderSection<'a> {
    let min_w = f64::from(measure_layout_box(f_bold, 13.0, DECK_IMAGE_SCALE as f32, &label).width);
    RenderSection {
        label,
        stacks: list,
        min_w,
    }
}

/// Groups card stacks into standard type sections + an optional Unique section and computes grid boxes.
fn build_section_boxes<'a>(
    stacks: &'a [CardStack],
    stats: &DeckStats,
    labels: &DeckImageLabels,
    f_bold: &FontArc,
    area_w: i32,
    area_h: i32,
    sep: i32,
) -> Vec<SectionBox<'a>> {
    let mut groups: BTreeMap<usize, Vec<&CardStack>> = BTreeMap::new();
    let mut uniques: Vec<&CardStack> = Vec::new();
    for stack in stacks {
        if stack.unique {
            uniques.push(stack);
        } else {
            groups.entry(stack.group).or_default().push(stack);
        }
    }

    let mut sections: Vec<RenderSection<'_>> = Vec::new();
    for (group, list) in groups {
        let n = stats.types[group];
        let type_name = labels.types[group][usize::from(n > 1)].to_uppercase();
        sections.push(make_section(f_bold, list, format!("{type_name} · {n}")));
    }

    let u_section = (!uniques.is_empty()).then(|| {
        let count = uniques.len();
        let u_name = labels.uniques[usize::from(count > 1)].to_uppercase();
        make_section(f_bold, uniques, format!("{u_name} · {count}"))
    });

    match (sections.is_empty(), u_section) {
        (false, Some(u_sec)) => {
            let max_copies = stacks.iter().map(|s| s.refs.len()).max().unwrap_or(1);
            let norm_specs: Vec<SectionSpec> = sections
                .iter()
                .map(|s| SectionSpec {
                    count: s.stacks.len(),
                    min_w: s.min_w,
                })
                .collect();
            let u_spec = SectionSpec {
                count: u_sec.stacks.len(),
                min_w: u_sec.min_w,
            };
            let (uw, g1, g2) =
                compute_uniques_split(&norm_specs, u_spec, max_copies, area_w, area_h, sep);
            vec![
                SectionBox {
                    sections,
                    grid: g1,
                    x0: DECK_IMAGE_PAD,
                    box_w: area_w - uw - sep,
                },
                SectionBox {
                    sections: vec![u_sec],
                    grid: g2,
                    x0: DECK_IMAGE_PAD + area_w - uw,
                    box_w: uw,
                },
            ]
        }
        (false, None) => {
            let max_copies = stacks.iter().map(|s| s.refs.len()).max().unwrap_or(1);
            let specs: Vec<SectionSpec> = sections
                .iter()
                .map(|s| SectionSpec {
                    count: s.stacks.len(),
                    min_w: s.min_w,
                })
                .collect();
            let grid = compute_layout(&specs, max_copies, area_w, area_h);
            vec![SectionBox {
                sections,
                grid,
                x0: DECK_IMAGE_PAD,
                box_w: area_w,
            }]
        }
        (true, Some(u_sec)) => {
            let max_copies = stacks.iter().map(|s| s.refs.len()).max().unwrap_or(1);
            let spec = SectionSpec {
                count: u_sec.stacks.len(),
                min_w: u_sec.min_w,
            };
            let grid = compute_layout(&[spec], max_copies, area_w, area_h);
            vec![SectionBox {
                sections: vec![u_sec],
                grid,
                x0: DECK_IMAGE_PAD,
                box_w: area_w,
            }]
        }
        (true, None) => Vec::new(),
    }
}

/// Renders all card section headers, dividers, stacked card thumbnails, and fallback Unique pills.
fn draw_card_sections(
    canvas: &mut Canvas,
    boxes: &[SectionBox<'_>],
    layout: &SectionGridLayout,
    dctx: &DrawCtx<'_>,
    complete: &mut bool,
) {
    let scale_f = DECK_IMAGE_SCALE as f32;
    let f_bold = &dctx.assets.fonts.bold;
    let palette = &dctx.palette;
    let max_grid_h = boxes
        .iter()
        .map(|b| b.grid.total_height())
        .max()
        .unwrap_or(0);
    let top = layout.top0 + (layout.area_h - max_grid_h).max(0) / 2;
    let grid_top = top + layout.label_h;
    let pill_color = [0xc3, 0x74, 0x24, 255];
    let empty_color = [0xec, 0xe6, 0xea, 255];
    let shadow_color = [0, 0, 0, gd_alpha_to_u8(92)];

    let mut thumbs: HashMap<(String, i32, i32), Option<RgbaImage>> = HashMap::new();

    for (b_idx, sbox) in boxes.iter().enumerate() {
        let grid = &sbox.grid;
        let radius = ((grid.w as f32) * 0.05).round().max(4.0);
        let used_w: f64 = grid.widths.iter().sum::<f64>()
            + f64::from(grid.sep * (sbox.sections.len() as i32 - 1));
        let mut sx0 = f64::from(sbox.x0) + (f64::from(sbox.box_w) - used_w) / 2.0;

        for (i, sec) in sbox.sections.iter().enumerate() {
            if i > 0 || b_idx > 0 {
                let line_x = if b_idx > 0 && i == 0 {
                    f64::from(sbox.x0 - layout.sep / 2)
                } else {
                    sx0 - f64::from(grid.sep / 2)
                };
                draw_rect_inclusive(
                    canvas,
                    line_x as f32,
                    layout.top0 as f32,
                    line_x as f32,
                    (DECK_IMAGE_HEIGHT - 16) as f32,
                    palette.line,
                );
            }

            draw_text_top(
                canvas,
                f_bold,
                13.0,
                sx0 as f32,
                (top + 2) as f32,
                palette.ink,
                &sec.label,
            );

            let cols = grid.cols[i].max(1) as usize;
            for (j, stack) in sec.stacks.iter().enumerate() {
                let sx = sx0 as f32 + ((j % cols) as f32) * ((grid.w + grid.gap) as f32);
                let sy = grid_top as f32 + ((j / cols) as f32) * ((grid.row_h + grid.row_gap) as f32);

                for (c, reference) in stack.refs.iter().enumerate() {
                    let cy = sy + (c as f32) * (grid.off as f32);
                    // Card drop shadow
                    canvas.fill_rounded_rect(
                        k(sx + 1.0),
                        k(cy + 2.0),
                        k(grid.w as f32),
                        k(grid.h as f32),
                        k(radius),
                        shadow_color,
                    );

                    let cache_key = (reference.clone(), grid.w, grid.h);
                    let thumb_opt = thumbs.entry(cache_key).or_insert_with(|| {
                        let source = load_card_source(dctx, reference, complete)?;
                        Some(make_cover_thumb(
                            &source,
                            k(grid.w as f32) as u32,
                            k(grid.h as f32) as u32,
                            k(radius) as u32,
                            [0.0, 0.0, 1.0, 1.0],
                            false,
                        ))
                    });

                    if let Some(thumb) = thumb_opt {
                        canvas.blend_rgba_image(thumb, k_i32(sx), k_i32(cy));
                    } else {
                        canvas.fill_rounded_rect(
                            k(sx),
                            k(cy),
                            k(grid.w as f32),
                            k(grid.h as f32),
                            k(radius),
                            empty_color,
                        );
                        let mut ty = cy + 10.0;
                        let wrapped = wrap_text(
                            11.0,
                            &stack.name,
                            f64::from((grid.w - 12).max(8)),
                            3,
                            |sz, s| f64::from(measure_layout_box(f_bold, sz as f32, scale_f, s).width),
                        );
                        for l in wrapped {
                            ty = draw_text_top(canvas, f_bold, 11.0, sx + 6.0, ty, palette.ink, &l)
                                + 5.0;
                        }
                    }
                }

                // Fallback "UNIQUE" pill when Unique card data was unavailable.
                if stack.unique
                    && stack
                        .refs
                        .first()
                        .is_none_or(|r| !dctx.fetched.unique_faces.contains_key(r))
                {
                    let pill_label = dctx.labels.unique.to_uppercase();
                    let pw = measure_layout_box(f_bold, 11.0, scale_f, &pill_label).width + 16.0;
                    let px = sx + (grid.w as f32 - pw) / 2.0;
                    let py = sy + grid.h as f32 - 9.0;
                    canvas.fill_rounded_rect(
                        k(px),
                        k(py),
                        k(pw),
                        k(18.0),
                        k(9.0),
                        pill_color,
                    );
                    draw_text_top(
                        canvas,
                        f_bold,
                        11.0,
                        px + 8.0,
                        py + 5.0,
                        palette.white,
                        &pill_label,
                    );
                }
            }

            sx0 += grid.widths[i] + f64::from(grid.sep);
        }
    }
}

/// Synchronous CPU-bound deck preview renderer returning `(Canvas, complete)` (exact port of `deckImageRender`).
pub fn render_deck_canvas(
    deck: &DeckInput,
    lang: &str,
    deck_url: &str,
    fetched: &FetchedResources,
    assets: &RenderAssets,
) -> Result<(Canvas, bool), DeckImageError> {
    let labels = assets.catalog.labels(lang);
    let (_, panel_hex) = deck_preview_colors(deck, &assets.catalog);
    let panel_rgb = parse_hex_rgb(&panel_hex);
    let panel_rgba = [panel_rgb[0], panel_rgb[1], panel_rgb[2], 255];

    let stacks = build_stacks(deck);
    let stats = compute_stats(deck);
    let unique_lang = if lang == "fr" { "fr" } else { "en" };
    let mut complete = !assets.unique_rendering_available() || fetched.all_uniques_resolved;
    let dctx = DrawCtx {
        assets,
        fetched,
        labels: &labels,
        palette: Palette::default_theme(),
        lang,
        unique_lang,
    };

    let mut canvas = Canvas::new(OUTPUT_WIDTH, OUTPUT_HEIGHT)?;

    // Background & top faction banner
    canvas.fill_rect(
        0.0,
        0.0,
        OUTPUT_WIDTH as f32,
        OUTPUT_HEIGHT as f32,
        dctx.palette.white,
    );
    canvas.fill_rect(
        0.0,
        0.0,
        OUTPUT_WIDTH as f32,
        k(DECK_IMAGE_BANNER as f32),
        panel_rgba,
    );

    // ── Banner right-to-left: QR code, total biome power, cost curve, deck identity ──
    let mut right = DECK_IMAGE_WIDTH as f32 - DECK_IMAGE_PAD as f32;
    let banner_y_shift = (DECK_IMAGE_BANNER - 132) as f32 / 2.0;
    if !deck_url.is_empty()
        && draw_banner_qr(
            &mut canvas,
            deck_url,
            right - 100.0,
            ((DECK_IMAGE_BANNER - 100) / 2) as f32,
            100.0,
        )
    {
        right -= 100.0 + 32.0;
    }

    let bx = right - 160.0;
    draw_banner_power(&mut canvas, bx, banner_y_shift, &stats, &dctx);

    let cw = 210.0_f32;
    let cx = bx - 36.0 - cw;
    draw_banner_curve(&mut canvas, cx, cw, banner_y_shift, &stats.curve, &dctx);

    draw_banner_identity(
        &mut canvas,
        deck,
        cx - 32.0,
        panel_rgb,
        &stats,
        &dctx,
        &mut complete,
    );

    // ── Card sections below banner ──
    let area_w = DECK_IMAGE_WIDTH - 2 * DECK_IMAGE_PAD;
    let layout = SectionGridLayout {
        top0: DECK_IMAGE_BANNER + 18,
        label_h: 26,
        area_h: DECK_IMAGE_HEIGHT - (DECK_IMAGE_BANNER + 18) - 16 - 26,
        sep: 36,
    };
    let boxes = build_section_boxes(
        &stacks,
        &stats,
        dctx.labels,
        &dctx.assets.fonts.bold,
        area_w,
        layout.area_h,
        layout.sep,
    );
    if !boxes.is_empty() {
        draw_card_sections(&mut canvas, &boxes, &layout, &dctx, &mut complete);
    }

    Ok((canvas, complete))
}

/// Renders a deck preview synchronously to JPEG bytes (`3600x1890`, quality 92).
pub fn render_deck_jpeg(
    deck: &DeckInput,
    lang: &str,
    deck_url: &str,
    fetched: &FetchedResources,
    assets: &RenderAssets,
) -> Result<RenderOutput, DeckImageError> {
    let (canvas, complete) = render_deck_canvas(deck, lang, deck_url, fetched, assets)?;
    let jpeg = canvas.encode_jpeg(DECK_IMAGE_JPEG_QUALITY)?;
    Ok(RenderOutput { jpeg, complete })
}

/// Renders the banner QR code on a white rounded square with 5 layout units of quiet zone
/// (exact port of `deckImageQr`).
fn draw_banner_qr(canvas: &mut Canvas, text: &str, x: f32, y: f32, size: f32) -> bool {
    let Some(qr) = generate_qr_matrix(text) else {
        return false;
    };
    let n = qr.size();
    canvas.fill_rounded_rect(k(x), k(y), k(size), k(size), k(6.0), [255, 255, 255, 255]);
    let ink = [0, 0, 0, 255];
    let module = (size - 10.0) / (n as f32);
    for r in 0..n {
        for c in 0..n {
            if !qr.is_dark(r, c) {
                continue;
            }
            let px1 = k(x + 5.0 + (c as f32) * module);
            let py1 = k(y + 5.0 + (r as f32) * module);
            let px2 = k(x + 5.0 + ((c + 1) as f32) * module);
            let py2 = k(y + 5.0 + ((r + 1) as f32) * module);
            canvas.fill_rect(px1, py1, (px2 - px1).max(1.0), (py2 - py1).max(1.0), ink);
        }
    }
    true
}
