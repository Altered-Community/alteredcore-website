use crate::error::DeckImageError;
use ab_glyph::{Font, FontArc, PxScale, ScaleFont};
use std::path::Path;

/// Loaded fonts used for the deck banner, card placeholders, and Unique card faces.
///
/// Cheap to clone (`Arc`-backed) and `Send + Sync`.
#[derive(Clone)]
pub struct FontSet {
    pub title: FontArc,
    pub regular: FontArc,
    pub bold: FontArc,
    pub icons: Option<FontArc>,
    pub circled: Option<FontArc>,
}

impl std::fmt::Debug for FontSet {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FontSet")
            .field("has_icons", &self.icons.is_some())
            .field("has_circled", &self.circled.is_some())
            .finish()
    }
}

impl FontSet {
    /// Load a `FontSet` from raw bytes (supports `.ttf`, `.otf`, `.woff`, and `.woff2`).
    pub fn from_bytes(
        title: &[u8],
        regular: &[u8],
        bold: &[u8],
        icons: Option<&[u8]>,
        circled: Option<&[u8]>,
    ) -> Result<Self, DeckImageError> {
        let title = load_font_bytes("title", title)?;
        let regular = load_font_bytes("regular", regular)?;
        let bold = load_font_bytes("bold", bold)?;
        let icons = match icons {
            Some(bytes) => Some(load_font_bytes("icons", bytes)?),
            None => None,
        };
        let circled = match circled {
            Some(bytes) => Some(load_font_bytes("circled", bytes)?),
            None => None,
        };
        Ok(Self {
            title,
            regular,
            bold,
            icons,
            circled,
        })
    }

    /// Build a `FontSet` using a single TTF/OTF/WOFF2 font for title, regular, and bold
    /// (useful as a Figtree or test fallback).
    pub fn from_single_font_bytes(bytes: &[u8]) -> Result<Self, DeckImageError> {
        let font = load_font_bytes("fallback", bytes)?;
        Ok(Self {
            title: font.clone(),
            regular: font.clone(),
            bold: font,
            icons: None,
            circled: None,
        })
    }

    /// Load fonts from configured directories, matching `alteredcore-website`'s layout:
    /// - `site_fonts_dir`: `Tiller-Bold.ttf`, `HapticPro-Regular.ttf`, `HapticPro-Extrabold.ttf`
    ///   (with Figtree `.ttf`/`.woff2` fallback if present).
    /// - `unique_fonts_dir` (optional): `alteredicons.woff2`, `NotoSansSymbols-circled.woff2`.
    pub fn from_dirs(
        site_fonts_dir: &Path,
        unique_fonts_dir: Option<&Path>,
    ) -> Result<Self, DeckImageError> {
        let regular = load_first_existing(
            site_fonts_dir,
            &[
                "HapticPro-Regular.ttf",
                "HapticPro-Regular.woff2",
                "Figtree-Regular.ttf",
                "figtree-latin-wght-normal.woff2",
            ],
        )?;
        let bold = load_first_existing(
            site_fonts_dir,
            &[
                "HapticPro-Extrabold.ttf",
                "HapticPro-Extrabold.woff2",
                "Figtree-Bold.ttf",
                "figtree-latin-wght-normal.woff2",
            ],
        )
        .unwrap_or_else(|_| regular.clone());
        let title = load_first_existing(
            site_fonts_dir,
            &[
                "Tiller-Bold.ttf",
                "HapticPro-Extrabold.ttf",
                "Figtree-Bold.ttf",
            ],
        )
        .unwrap_or_else(|_| bold.clone());

        let search_dirs: Vec<&Path> = match unique_fonts_dir {
            Some(u) => vec![u, site_fonts_dir],
            None => vec![site_fonts_dir],
        };

        let icons = search_dirs.iter().find_map(|dir| {
            load_first_existing(dir, &["alteredicons.woff2", "alteredicons.ttf"]).ok()
        });
        let circled = search_dirs.iter().find_map(|dir| {
            load_first_existing(
                dir,
                &[
                    "NotoSansSymbols-circled.woff2",
                    "NotoSansSymbols-circled.ttf",
                ],
            )
            .ok()
        });

        Ok(Self {
            title,
            regular,
            bold,
            icons,
            circled,
        })
    }

    /// True when both Unique card icon/circled fonts are loaded.
    pub fn has_unique_fonts(&self) -> bool {
        self.icons.is_some() && self.circled.is_some()
    }
}

/// Decodes a TTF/OTF/WOFF/WOFF2 font buffer into an `ab_glyph::FontArc`.
pub fn load_font_bytes(name: &str, bytes: &[u8]) -> Result<FontArc, DeckImageError> {
    let decoded = if bytes.starts_with(b"wOF2") {
        wuff::decompress_woff2(bytes).map_err(|e| DeckImageError::FontLoad {
            name: name.to_owned(),
            reason: format!("woff2 decompress failed: {e:?}"),
        })?
    } else if bytes.starts_with(b"wOFF") {
        wuff::decompress_woff1(bytes).map_err(|e| DeckImageError::FontLoad {
            name: name.to_owned(),
            reason: format!("woff1 decompress failed: {e:?}"),
        })?
    } else {
        bytes.to_vec()
    };

    FontArc::try_from_vec(decoded).map_err(|e| DeckImageError::FontLoad {
        name: name.to_owned(),
        reason: e.to_string(),
    })
}

/// Loads a font file from disk (supports `.ttf`, `.otf`, `.woff`, `.woff2`).
pub fn load_font_file(path: &Path) -> Result<FontArc, DeckImageError> {
    let bytes = std::fs::read(path).map_err(|source| DeckImageError::AssetIo {
        path: path.to_path_buf(),
        source,
    })?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("font");
    load_font_bytes(name, &bytes)
}

fn load_first_existing(dir: &Path, candidates: &[&str]) -> Result<FontArc, DeckImageError> {
    for candidate in candidates {
        let path = dir.join(candidate);
        if path.is_file() {
            return load_font_file(&path);
        }
    }
    Err(DeckImageError::FontLoad {
        name: candidates.join(" / "),
        reason: format!("none of the candidate fonts found in {}", dir.display()),
    })
}

/// Converts a CSS pixel font size (matching FreeType/GD `px * 0.75 pt @ 96 dpi`) to `ab_glyph::PxScale`.
pub fn css_px_to_scale(font: &FontArc, css_px: f32) -> PxScale {
    let em = font.units_per_em().unwrap_or(1000.0).max(1.0);
    let height = font.height_unscaled().max(1.0);
    PxScale::from(css_px * (height / em))
}

/// Measured width and cap height (ascent of `'H'`) in pixels at `css_px`.
#[derive(Debug, Clone, Copy)]
pub struct TextMetrics {
    pub width: f32,
    pub ascent: f32,
}

/// Measures the advance width of `text` (including spaces and kerning) at `css_px`.
pub fn measure_advance(font: &FontArc, css_px: f32, text: &str) -> f32 {
    if text.is_empty() || css_px <= 0.0 {
        return 0.0;
    }
    let scale = css_px_to_scale(font, css_px);
    let scaled = font.as_scaled(scale);
    let mut width = 0.0_f32;
    let mut prev = None;
    for ch in text.chars() {
        let gid = scaled.glyph_id(ch);
        if let Some(p) = prev {
            width += scaled.kern(p, gid);
        }
        width += scaled.h_advance(gid);
        prev = Some(gid);
    }
    width
}

/// Measures cap height (top of `'H'` above baseline) in pixels at `css_px`, matching `imagettfbbox(..., 'H')[7]`.
pub fn cap_height(font: &FontArc, css_px: f32) -> f32 {
    if css_px <= 0.0 {
        return 0.0;
    }
    let scale = css_px_to_scale(font, css_px);
    let scaled = font.as_scaled(scale);
    let glyph = scaled.scaled_glyph('H');
    if let Some(outlined) = font.outline_glyph(glyph) {
        let h = -outlined.px_bounds().min.y;
        if h > 1.0 {
            return h;
        }
    }
    scaled.ascent().max(css_px * 0.72)
}

/// Measures `(width, ascent)` in logical layout units (where canvas is rendered at `scale`×).
pub fn measure_layout_box(font: &FontArc, css_px: f32, scale_factor: f32, text: &str) -> TextMetrics {
    let scaled_px = css_px * scale_factor;
    TextMetrics {
        width: measure_advance(font, scaled_px, text) / scale_factor,
        ascent: cap_height(font, scaled_px) / scale_factor,
    }
}
