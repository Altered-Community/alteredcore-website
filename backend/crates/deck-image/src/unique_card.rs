use crate::canvas::{
    Canvas, decode_image_bytes, gd_alpha_to_u8, make_cover_thumb, paste_image_centered,
};
use crate::error::DeckImageError;
use crate::fonts::{FontSet, cap_height, measure_advance};
use crate::model::UniqueCardData;
use crate::qr::generate_qr_matrix;
use ab_glyph::FontArc;
use image::RgbaImage;
use regex::Regex;
use std::collections::HashMap;
use std::path::Path;
use std::sync::OnceLock;

/// Unique card face canvas width in pixels (`unique-card.php`).
pub const DECK_UNIQUE_W: u32 = 744;
/// Unique card face canvas height in pixels (`unique-card.php`).
pub const DECK_UNIQUE_H: u32 = 1039;
/// Number of main ability lines from which tall frames (`T2`/`T4`) are always used.
pub const DECK_UNIQUE_LONG_LINES: usize = 4;
/// Equivalent character budget added per main ability line beyond 3 when picking the main font size.
pub const DECK_UNIQUE_EXTRA_LINE_CHARS: usize = 65;

/// Supported Unique card frame variants (`T1`/`T2` include support box; `T2`/`T4` are tall main-text frames).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum UniqueFrame {
    T1,
    T2,
    T3,
    T4,
}

impl UniqueFrame {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::T1 => "T1",
            Self::T2 => "T2",
            Self::T3 => "T3",
            Self::T4 => "T4",
        }
    }

    /// Middle of the main text's first line (% of card height), matching `DECK_UNIQUE_EFFECT_Y`.
    pub fn effect_y_pct(self) -> f32 {
        match self {
            Self::T1 => 65.5,
            Self::T2 => 58.0,
            Self::T3 => 73.0,
            Self::T4 => 65.0,
        }
    }

    pub fn has_support_box(self) -> bool {
        matches!(self, Self::T1 | Self::T2)
    }
}

/// Pre-loaded raster assets for Unique card face rendering (frames, biome badges, set logos).
#[derive(Debug, Clone, Default)]
pub struct UniqueCardAssets {
    /// Faction frame overlays keyed by `"{FACTION}_{FRAME}"` (e.g. `"LY_T1"`).
    pub frames: HashMap<String, RgbaImage>,
    /// Biome badge images keyed by `"{BIOME}_{VARIANT}"` (e.g. `"FOREST_BIG"`).
    pub biomes: HashMap<String, RgbaImage>,
    /// Set logos keyed by set code (e.g. `"CORE"`, `"ALIZE"`, plus `"Altered-Swirl"` fallback).
    pub logos: HashMap<String, RgbaImage>,
}

impl UniqueCardAssets {
    /// Loads frames, biome badges, and set logos from `features/cards/assets/deck-image/`
    /// (legacy layout fallback).
    pub fn load_from_dir(deck_image_assets_dir: &Path) -> Self {
        Self::load_with_renderer_dir(deck_image_assets_dir, None)
    }

    /// Loads official PNG frames from `assets/card-renderer/frames/OFFICIAL/` when provided
    /// (falling back to `deck_image_assets_dir/frames/{FACTION}_{FRAME}.webp`), plus biome badges
    /// and set logos from `features/cards/assets/deck-image/`.
    pub fn load_with_renderer_dir(
        deck_image_assets_dir: &Path,
        renderer_assets_dir: Option<&Path>,
    ) -> Self {
        let mut assets = Self::default();

        // Official PNG frames first (`assets/card-renderer/frames/OFFICIAL/{F}/ALT_{F}_U_FRAME_CHARACTER_{T}.png`),
        // fallback to legacy `frames/{FACTION}_{FRAME}.webp`.
        let legacy_frames_dir = deck_image_assets_dir.join("frames");
        let official_frames_dir = renderer_assets_dir.map(|d| d.join("frames").join("OFFICIAL"));
        for faction in ["AX", "BR", "LY", "MU", "OR", "YZ"] {
            for frame in ["T1", "T2", "T3", "T4"] {
                let key = format!("{faction}_{frame}");
                let img = official_frames_dir
                    .as_ref()
                    .and_then(|dir| {
                        load_image_optional(
                            &dir.join(faction)
                                .join(format!("ALT_{faction}_U_FRAME_CHARACTER_{frame}.png")),
                        )
                    })
                    .or_else(|| load_image_optional(&legacy_frames_dir.join(format!("{key}.webp"))));
                if let Some(img) = img {
                    assets.frames.insert(key, img);
                }
            }
        }

        // Biomes: biomes/ALT_COMPONENT_{BIOME}_{VARIANT}.png
        let biomes_dir = deck_image_assets_dir.join("biomes");
        for biome in ["FOREST", "MOUNTAIN", "OCEAN"] {
            for variant in ["BIG", "MID", "SMALL", "ZERO"] {
                let key = format!("{biome}_{variant}");
                let file = biomes_dir.join(format!("ALT_COMPONENT_{key}.png"));
                if let Some(img) = load_image_optional(&file) {
                    assets.biomes.insert(key, img);
                }
            }
        }

        // Logos: logos/*.png
        let logos_dir = deck_image_assets_dir.join("logos");
        if let Ok(entries) = std::fs::read_dir(&logos_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|s| s.to_str()) == Some("png")
                    && let Some(stem) = path.file_stem().and_then(|s| s.to_str())
                    && let Some(img) = load_image_optional(&path)
                {
                    assets.logos.insert(stem.to_owned(), img);
                }
            }
        }

        assets
    }

    /// True when at least the reference `LY_T1` frame is available (matching `deckUniqueAvailable`).
    pub fn has_frames(&self) -> bool {
        self.frames.contains_key("LY_T1") || !self.frames.is_empty()
    }
}

fn load_image_optional(path: &Path) -> Option<RgbaImage> {
    let bytes = std::fs::read(path).ok()?;
    decode_image_bytes(&bytes)
}

/// Inline text style flags parsed from Altered card effect markup.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct TextStyle {
    pub bold: bool,
    pub underline: bool,
    pub gold: bool,
    pub italic: bool,
}

/// A parsed segment within a single card ability line.
#[derive(Debug, Clone, PartialEq)]
pub enum EffectPart {
    Text { text: String, style: TextStyle },
    Icon { glyph: char, scale: f32 },
    Number { glyph: char },
}

/// True for status keywords (`Fleeting`, `Anchored`, `Asleep` + translations) rendered bold + underlined.
pub fn is_underlined_keyword(keyword: &str) -> bool {
    matches!(
        keyword.trim().to_lowercase().as_str(),
        "fleeting"
            | "fleeting_char"
            | "fleeting_cha_p"
            | "anchored"
            | "anchored_fs"
            | "anchored_cha_p"
            | "asleep"
            | "asleep_cha_p"
            | "fugace"
            | "fugaces"
            | "ancré"
            | "ancrée"
            | "ancrés"
            | "ancrées"
            | "endormi"
            | "endormie"
            | "endormis"
            | "endormies"
            | "fugacidad"
            | "anclaje"
            | "sueño"
            | "vergänglich"
            | "vergängliche"
            | "verankert"
            | "schlafend"
            | "fugaci"
            | "ancorato"
            | "dormiente"
    )
}

fn icon_glyph(code: &str) -> Option<(char, f32)> {
    match code {
        "R" => Some(('\u{e024}', 1.0)),
        "J" => Some(('\u{e026}', 0.8)),
        "H" => Some(('\u{e023}', 1.0)),
        "T" => Some(('\u{e027}', 1.0)),
        "D" => Some(('\u{e029}', 1.2)),
        "O" => Some(('\u{e02d}', 1.0)),
        "M" => Some(('\u{e025}', 1.0)),
        "V" => Some(('\u{e037}', 1.0)),
        "I" => Some(('\u{e02f}', 0.8)),
        _ => None,
    }
}

const CIRCLED_DIGITS: [char; 10] = [
    '\u{24ea}', '\u{2776}', '\u{2777}', '\u{2778}', '\u{2779}', '\u{277a}', '\u{277b}', '\u{277c}',
    '\u{277d}', '\u{277e}',
];

/// Parses card ability markup into lines of styled text, icon glyphs, and circled numbers
/// (exact port of `deckUniqueLines`).
pub fn parse_unique_lines(text: &str) -> Vec<Vec<EffectPart>> {
    static SPLIT_RE: OnceLock<Regex> = OnceLock::new();
    static TOKEN_RE: OnceLock<Regex> = OnceLock::new();

    if text.trim().is_empty() {
        return Vec::new();
    }

    let normalized = text.replace('—', "-");
    let split_re = SPLIT_RE.get_or_init(|| Regex::new(r"\r?\n| {2}").expect("valid split regex"));
    let token_re = TOKEN_RE.get_or_init(|| {
        Regex::new(r"\[\[(.*?)\]\]|\[\]|\[(.*?)\]|#(.*?)#|\{([A-Za-z0-9])\}|[()]")
            .expect("valid token regex")
    });

    let mut lines = Vec::new();
    for raw in split_re.split(&normalized) {
        let mut parts: Vec<EffectPart> = Vec::new();
        let mut italic = false;

        let push_text = |parts: &mut Vec<EffectPart>, t: &str, mut style: TextStyle, it: bool| {
            if t.is_empty() {
                return;
            }
            if it {
                style.italic = true;
            }
            if let Some(EffectPart::Text {
                text: prev_text,
                style: prev_style,
            }) = parts.last_mut()
                && *prev_style == style
            {
                prev_text.push_str(t);
                return;
            }
            parts.push(EffectPart::Text {
                text: t.to_owned(),
                style,
            });
        };

        let mut at = 0usize;
        for caps in token_re.captures_iter(raw) {
            let m = caps.get(0).expect("full match");
            push_text(&mut parts, &raw[at..m.start()], TextStyle::default(), italic);
            at = m.end();
            let tok = m.as_str();

            if let Some(link) = caps.get(1)
                && tok.starts_with("[[")
            {
                push_text(
                    &mut parts,
                    link.as_str(),
                    TextStyle {
                        bold: true,
                        underline: true,
                        ..TextStyle::default()
                    },
                    italic,
                );
            } else if tok == "[]" {
                push_text(&mut parts, " ", TextStyle::default(), italic);
            } else if let Some(kw) = caps.get(2) {
                let underline = is_underlined_keyword(kw.as_str());
                push_text(
                    &mut parts,
                    kw.as_str(),
                    TextStyle {
                        bold: true,
                        underline,
                        ..TextStyle::default()
                    },
                    italic,
                );
            } else if let Some(gold) = caps.get(3) {
                push_text(
                    &mut parts,
                    gold.as_str(),
                    TextStyle {
                        gold: true,
                        ..TextStyle::default()
                    },
                    italic,
                );
            } else if let Some(code_match) = caps.get(4) {
                let code = code_match.as_str().to_ascii_uppercase();
                if let Some((glyph, scale)) = icon_glyph(&code) {
                    parts.push(EffectPart::Icon { glyph, scale });
                } else if code.len() == 1 && code.as_bytes()[0].is_ascii_digit() {
                    let idx = (code.as_bytes()[0] - b'0') as usize;
                    parts.push(EffectPart::Number {
                        glyph: CIRCLED_DIGITS[idx],
                    });
                } else {
                    push_text(
                        &mut parts,
                        code_match.as_str(),
                        TextStyle {
                            bold: true,
                            ..TextStyle::default()
                        },
                        italic,
                    );
                }
            } else if tok == "(" {
                push_text(&mut parts, "(", TextStyle::default(), italic);
                italic = true;
            } else {
                italic = false;
                push_text(&mut parts, ")", TextStyle::default(), italic);
            }
        }
        push_text(&mut parts, &raw[at..], TextStyle::default(), italic);

        let has_content = parts.iter().any(|p| match p {
            EffectPart::Text { text, .. } => !text.trim().is_empty(),
            EffectPart::Icon { .. } | EffectPart::Number { .. } => true,
        });
        if has_content {
            lines.push(parts);
        }
    }
    lines
}

/// Printed character length used to pick effect font sizes (matches `deckUniqueLength`).
pub fn printed_length(lines: &[Vec<EffectPart>]) -> usize {
    let mut n = 0usize;
    for line in lines {
        for part in line {
            match part {
                EffectPart::Text { text, .. } => n += text.chars().count(),
                EffectPart::Icon { .. } | EffectPart::Number { .. } => n += 1,
            }
        }
    }
    n + lines.len().saturating_sub(1)
}

fn step_size(length: usize, mut base: i32, steps: &[(usize, i32)]) -> i32 {
    for &(from, px) in steps {
        if length >= from {
            base = px;
        }
    }
    base
}

/// Main effect font size in px on the 744px unique card (matches `deckUniqueMainFontPx`).
pub fn main_font_px(lines: &[Vec<EffectPart>]) -> i32 {
    let effective =
        printed_length(lines) + lines.len().saturating_sub(3) * DECK_UNIQUE_EXTRA_LINE_CHARS;
    step_size(
        effective,
        31,
        &[
            (180, 28),
            (250, 25),
            (330, 22),
            (420, 19),
            (520, 17),
            (640, 15),
        ],
    )
}

/// Support/echo effect font size in px on the 744px unique card.
pub fn echo_font_px(lines: &[Vec<EffectPart>]) -> i32 {
    step_size(printed_length(lines), 25, &[(120, 22), (180, 19), (250, 16)])
}

/// Picks the Unique card frame (`T1`–`T4`) from main/echo effect lengths and line counts
/// (exact port of `deckUniqueFrame`).
pub fn select_unique_frame(card: &UniqueCardData, lang: &str) -> UniqueFrame {
    static ICON_RE: OnceLock<Regex> = OnceLock::new();
    static WS_RE: OnceLock<Regex> = OnceLock::new();

    let main = card
        .main_effect
        .as_ref()
        .map(|m| m.resolve(lang))
        .unwrap_or_default();
    let icon_re = ICON_RE.get_or_init(|| Regex::new(r"\{[A-Za-z0-9]\}").expect("valid icon regex"));
    let ws_re = WS_RE.get_or_init(|| Regex::new(r"\r?\n| {2,}").expect("valid ws regex"));

    let no_icons = icon_re.replace_all(&main, "X").replace("[]", "");
    let raw = ws_re.replace_all(&no_icons, " ");
    let long = raw.trim().chars().count() >= 200
        || parse_unique_lines(&main).len() >= DECK_UNIQUE_LONG_LINES;

    let has_echo = card
        .echo_effect
        .as_ref()
        .is_some_and(|e| !e.resolve(lang).is_empty());

    match (has_echo, long) {
        (true, true) => UniqueFrame::T2,
        (true, false) => UniqueFrame::T1,
        (false, true) => UniqueFrame::T4,
        (false, false) => UniqueFrame::T3,
    }
}

/// Biome badge visual size variant (`ZERO`, `SMALL`, `MID`, `BIG`), matching `deckUniqueBiomeVariants`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiomeVariant {
    Zero,
    Small,
    Mid,
    Big,
}

impl BiomeVariant {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Zero => "ZERO",
            Self::Small => "SMALL",
            Self::Mid => "MID",
            Self::Big => "BIG",
        }
    }
}

/// Computes `[forest, mountain, ocean]` badge variants (exact port of `deckUniqueBiomeVariants`).
pub fn biome_variants(values: [i32; 3]) -> [BiomeVariant; 3] {
    let non_zero: Vec<i32> = values.into_iter().filter(|&v| v > 0).collect();
    let max = values.into_iter().max().unwrap_or(0);
    let min = non_zero.iter().copied().min();
    let all_non_zero = non_zero.len() == values.len();

    let count_of = |target: i32| values.iter().filter(|&&v| v == target).count();

    values.map(|v| {
        if v == 0 {
            BiomeVariant::Zero
        } else if v == max && count_of(max) == 1 && non_zero.len() >= 2 {
            BiomeVariant::Big
        } else if min == Some(v) && count_of(v) == 1 && all_non_zero {
            BiomeVariant::Small
        } else {
            BiomeVariant::Mid
        }
    })
}

/// Renders a complete `744x1039` Unique card face (exact port of `deckUniqueRender`).
pub fn render_unique_card(
    card: &UniqueCardData,
    art: Option<&RgbaImage>,
    lang: &str,
    fonts: &FontSet,
    assets: &UniqueCardAssets,
) -> Result<RgbaImage, DeckImageError> {
    let w = DECK_UNIQUE_W as f32;
    let h = DECK_UNIQUE_H as f32;
    let pct_w = |p: f32| p * w / 100.0;
    let pct_h = |p: f32| p * h / 100.0;

    let reference = card.reference.as_str();
    let raw_faction = card
        .faction
        .as_ref()
        .map(|f| f.code.as_str())
        .filter(|s| !s.is_empty())
        .or_else(|| reference.split('_').nth(3))
        .unwrap_or("AX");
    let faction = match raw_faction {
        "AX" | "BR" | "LY" | "MU" | "OR" | "YZ" => raw_faction,
        _ => "AX",
    };
    let frame = select_unique_frame(card, lang);

    let mut canvas = Canvas::new(DECK_UNIQUE_W, DECK_UNIQUE_H)?;
    canvas.fill_rect(0.0, 0.0, w, h, [20, 16, 25, 255]);

    if let Some(art_img) = art
        && art_img.width() > 0
        && art_img.height() > 0
    {
        let cover = make_cover_thumb(
            art_img,
            DECK_UNIQUE_W,
            DECK_UNIQUE_H,
            0,
            [0.0, 0.0, 1.0, 1.0],
            true,
        );
        canvas.blend_rgba_image(&cover, 0, 0);
    }

    let has_stats = card.main_cost.is_some();
    let forest_val = card
        .forest_power
        .or_else(|| card.display_powers.as_ref().and_then(|d| d.forest))
        .unwrap_or(0);
    let mountain_val = card
        .mountain_power
        .or_else(|| card.display_powers.as_ref().and_then(|d| d.mountain))
        .unwrap_or(0);
    let ocean_val = card
        .ocean_power
        .or_else(|| card.display_powers.as_ref().and_then(|d| d.ocean))
        .unwrap_or(0);

    let powers = [
        ("FOREST", forest_val, 23.3_f32, 23.65_f32),
        ("MOUNTAIN", mountain_val, 30.1_f32, 30.05_f32),
        ("OCEAN", ocean_val, 36.8_f32, 36.4_f32),
    ];

    if has_stats {
        let variants = biome_variants([forest_val, mountain_val, ocean_val]);
        for ((biome, _, badge_y, _), variant) in powers.iter().zip(variants) {
            let key = format!("{biome}_{}", variant.as_str());
            if let Some(badge) = assets.biomes.get(&key) {
                paste_image_centered(
                    &mut canvas,
                    badge,
                    pct_w(14.75),
                    pct_h(*badge_y),
                    pct_w(25.5),
                    None,
                    false,
                );
            }
        }
    }

    let frame_key = format!("{faction}_{}", frame.as_str());
    if let Some(frame_img) = assets.frames.get(&frame_key) {
        paste_image_centered(&mut canvas, frame_img, w / 2.0, h / 2.0, w, None, false);
    }

    let white = [255, 255, 255, 255];
    let ink = [0, 0, 0, 255];

    let resolved_name = card.name.resolve(lang);
    let name = if resolved_name.is_empty() {
        reference
    } else {
        resolved_name.as_str()
    };
    draw_centered(
        &mut canvas,
        w / 2.0,
        pct_h(8.25),
        name,
        CenteredTextStyle {
            font: &fonts.bold,
            px: 34.0,
            color: white,
            shadow: false,
            anchor: Anchor::Center,
        },
    );

    let card_type = card
        .card_type
        .as_ref()
        .map(|t| t.name.resolve(lang))
        .unwrap_or_default();
    let subs: Vec<String> = card
        .card_sub_types
        .iter()
        .map(|s| s.name.resolve(lang))
        .filter(|s| !s.is_empty())
        .collect();
    let subtitle = if !subs.is_empty() {
        format!("{card_type} - {}", subs.join(", "))
    } else {
        card_type
    };
    draw_centered(
        &mut canvas,
        w / 2.0,
        pct_h(12.25),
        &subtitle,
        CenteredTextStyle {
            font: &fonts.regular,
            px: 28.0,
            color: ink,
            shadow: false,
            anchor: Anchor::Center,
        },
    );

    if has_stats {
        if let Some(mc) = card.main_cost {
            draw_centered(
                &mut canvas,
                pct_w(10.2),
                pct_h(7.75),
                &mc.to_string(),
                CenteredTextStyle {
                    font: &fonts.bold,
                    px: 58.0,
                    color: white,
                    shadow: true,
                    anchor: Anchor::Center,
                },
            );
        }
        let recall_str = card
            .recall_cost
            .map(|v| v.to_string())
            .unwrap_or_default();
        if !recall_str.is_empty() {
            draw_centered(
                &mut canvas,
                pct_w(17.3),
                pct_h(11.45),
                &recall_str,
                CenteredTextStyle {
                    font: &fonts.bold,
                    px: 48.0,
                    color: white,
                    shadow: true,
                    anchor: Anchor::Center,
                },
            );
        }
        for (_, value, _, text_y) in powers {
            draw_centered(
                &mut canvas,
                pct_w(10.5),
                pct_h(text_y),
                &value.to_string(),
                CenteredTextStyle {
                    font: &fonts.regular,
                    px: 46.0,
                    color: white,
                    shadow: true,
                    anchor: Anchor::Left,
                },
            );
        }
    }

    // Main effect text (narrows after 2 visual lines on T3/T4 to clear the QR code).
    let main_text = card
        .main_effect
        .as_ref()
        .map(|m| m.resolve(lang))
        .unwrap_or_default();
    let main_lines = parse_unique_lines(&main_text);
    let echo_text = card
        .echo_effect
        .as_ref()
        .map(|e| e.resolve(lang))
        .unwrap_or_default();
    let echo_lines = parse_unique_lines(&echo_text);

    let narrow = !frame.has_support_box();
    let main_px = main_font_px(&main_lines) as f32;
    draw_effect_lines(
        &mut canvas,
        fonts,
        &main_lines,
        EffectLayout {
            x: pct_w(8.0),
            y: pct_h(frame.effect_y_pct()),
            width: pct_w(85.0),
            px: main_px,
            narrow_from: narrow.then_some(2),
            narrow_width: pct_w(85.0) - pct_w(21.0),
        },
    );

    if !narrow && !echo_lines.is_empty() {
        let echo_px = echo_font_px(&echo_lines) as f32;
        draw_effect_lines(
            &mut canvas,
            fonts,
            &echo_lines,
            EffectLayout {
                x: pct_w(8.0),
                y: pct_h(85.5),
                width: pct_w(65.0),
                px: echo_px,
                narrow_from: None,
                narrow_width: 0.0,
            },
        );
    }

    // QR code of card reference (no quiet zone) with Altered swirl centered on a white pad.
    if let Some(qr) = generate_qr_matrix(reference) {
        let size = pct_w(17.0);
        let n = qr.size();
        let cx = pct_w(84.6);
        let cy = pct_h(86.5);
        let x0 = cx - size / 2.0;
        let y0 = cy - size / 2.0;
        canvas.fill_rect(x0.round(), y0.round(), size.round(), size.round(), white);
        for r in 0..n {
            for c in 0..n {
                if !qr.is_dark(r, c) {
                    continue;
                }
                let rx1 = (x0 + (c as f32) * size / (n as f32)).round();
                let ry1 = (y0 + (r as f32) * size / (n as f32)).round();
                let rx2 = (x0 + ((c + 1) as f32) * size / (n as f32)).round();
                let ry2 = (y0 + ((r + 1) as f32) * size / (n as f32)).round();
                canvas.fill_rect(rx1, ry1, (rx2 - rx1).max(1.0), (ry2 - ry1).max(1.0), ink);
            }
        }
        let pad = size * 0.22 * 1.24;
        canvas.fill_rect(
            (cx - pad / 2.0).round(),
            (cy - pad / 2.0).round(),
            pad.round() + 1.0,
            pad.round() + 1.0,
            white,
        );
        if let Some(swirl) = assets.logos.get("Altered-Swirl") {
            paste_image_centered(
                &mut canvas,
                swirl,
                cx,
                cy,
                size * 0.22,
                Some(size * 0.22),
                false,
            );
        }
    }

    // Set logo (white-tinted) & footer.
    let set = reference
        .split('_')
        .nth(1)
        .unwrap_or("")
        .to_ascii_uppercase();
    let valid_set = !set.is_empty()
        && set.len() <= 16
        && set
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
    let logo = if valid_set {
        assets
            .logos
            .get(&set)
            .or_else(|| assets.logos.get("Altered-Swirl"))
    } else {
        assets.logos.get("Altered-Swirl")
    };
    if let Some(logo_img) = logo {
        paste_image_centered(
            &mut canvas,
            logo_img,
            pct_w(7.3),
            pct_h(95.15),
            pct_w(5.8),
            Some(pct_h(3.3)),
            true,
        );
    }

    let number = card
        .collector_number_formatted_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| {
            let parts: Vec<&str> = reference.split('_').collect();
            let prefix = card
                .set
                .as_ref()
                .map(|s| s.code.as_str())
                .filter(|s| !s.is_empty())
                .map(|code| format!("{code}-"))
                .unwrap_or_default();
            let suffix = if parts.len() >= 6 {
                parts[3..].join("-")
            } else {
                reference.to_owned()
            };
            format!("{prefix}{suffix}")
        });

    let artist = card
        .artists
        .first()
        .map(|a| a.name.as_str())
        .unwrap_or("");
    let before = if !artist.is_empty() {
        format!("{number} ·  ")
    } else {
        format!("{number} · ")
    };
    let after = if !artist.is_empty() {
        format!(" {artist} · Altered Fan Content")
    } else {
        "Altered Fan Content".to_owned()
    };

    let pen_font = fonts.icons.as_ref().unwrap_or(&fonts.regular);
    let pen_str = "\u{e02e}";
    let wb = measure_advance(&fonts.regular, 20.0, &before);
    let wp = if !artist.is_empty() && fonts.icons.is_some() {
        measure_advance(pen_font, 20.0, pen_str)
    } else {
        0.0
    };
    let wa = measure_advance(&fonts.regular, 20.0, &after);
    let fx = pct_w(52.0) - (wb + wp + wa) / 2.0;
    let fy = pct_h(95.25);

    draw_centered(
        &mut canvas,
        fx,
        fy,
        &before,
        CenteredTextStyle {
            font: &fonts.regular,
            px: 20.0,
            color: white,
            shadow: false,
            anchor: Anchor::Left,
        },
    );
    if !artist.is_empty() && fonts.icons.is_some() {
        draw_centered(
            &mut canvas,
            fx + wb,
            fy,
            pen_str,
            CenteredTextStyle {
                font: pen_font,
                px: 20.0,
                color: white,
                shadow: false,
                anchor: Anchor::Left,
            },
        );
    }
    draw_centered(
        &mut canvas,
        fx + wb + wp,
        fy,
        &after,
        CenteredTextStyle {
            font: &fonts.regular,
            px: 20.0,
            color: white,
            shadow: false,
            anchor: Anchor::Left,
        },
    );

    Ok(canvas.to_rgba_image())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Anchor {
    Center,
    Left,
}

struct CenteredTextStyle<'a> {
    font: &'a FontArc,
    px: f32,
    color: [u8; 4],
    shadow: bool,
    anchor: Anchor,
}

fn draw_centered(
    canvas: &mut Canvas,
    cx: f32,
    cy: f32,
    text: &str,
    style: CenteredTextStyle<'_>,
) {
    let CenteredTextStyle {
        font,
        px,
        color,
        shadow,
        anchor,
    } = style;
    if text.is_empty() {
        return;
    }
    let w = measure_advance(font, px, text);
    let cap = cap_height(font, px);
    let x = if anchor == Anchor::Center {
        cx - w / 2.0
    } else {
        cx
    };
    let baseline = cy + cap / 2.0;
    if shadow {
        let dark = [0, 0, 0, gd_alpha_to_u8(114)];
        for (dx, dy) in [(0.0, 2.0), (-1.0, 2.0), (1.0, 2.0)] {
            canvas.draw_text_baseline(font, px, (x + dx).round(), (baseline + dy).round(), dark, text);
        }
    }
    canvas.draw_text_baseline(font, px, x.round(), baseline.round(), color, text);
}

struct EffectLayout {
    x: f32,
    y: f32,
    width: f32,
    px: f32,
    narrow_from: Option<usize>,
    narrow_width: f32,
}

fn draw_effect_lines(
    canvas: &mut Canvas,
    fonts: &FontSet,
    lines: &[Vec<EffectPart>],
    layout: EffectLayout,
) {
    let EffectLayout {
        x,
        y,
        width,
        px,
        narrow_from,
        narrow_width,
    } = layout;
    static WORD_RE: OnceLock<Regex> = OnceLock::new();
    let word_re = WORD_RE.get_or_init(|| Regex::new(r"[^ ]* *| +").expect("valid word regex"));

    let white = [255, 255, 255, 255];
    let gold = [0xc3, 0x74, 0x24, 255];
    let line_h = px * 1.2;
    let mut visual = 0usize;

    let icon_font = fonts.icons.as_ref().unwrap_or(&fonts.regular);
    let circled_font = fonts.circled.as_ref().unwrap_or(&fonts.regular);

    let atom_width = |atom: &EffectPart, trimmed: bool| -> f32 {
        match atom {
            EffectPart::Icon { glyph, scale } => {
                let mut buf = [0u8; 4];
                measure_advance(icon_font, px * scale, glyph.encode_utf8(&mut buf))
            }
            EffectPart::Number { glyph } => {
                let mut buf = [0u8; 4];
                measure_advance(circled_font, px * 1.3, glyph.encode_utf8(&mut buf))
            }
            EffectPart::Text { text, style } => {
                let s = if trimmed { text.trim_end() } else { text.as_str() };
                let f = if style.bold {
                    &fonts.bold
                } else {
                    &fonts.regular
                };
                measure_advance(f, px, s)
            }
        }
    };

    for parts in lines {
        let mut atoms: Vec<EffectPart> = Vec::new();
        for part in parts {
            match part {
                EffectPart::Text { text, style } => {
                    for m in word_re.find_iter(text) {
                        if !m.as_str().is_empty() {
                            atoms.push(EffectPart::Text {
                                text: m.as_str().to_owned(),
                                style: *style,
                            });
                        }
                    }
                }
                other => atoms.push(other.clone()),
            }
        }

        let mut rows: Vec<Vec<EffectPart>> = vec![Vec::new()];
        let mut r = 0usize;
        let mut used = 0.0_f32;

        for atom in atoms {
            let max_w = if narrow_from.is_some_and(|nf| visual + r >= nf) {
                narrow_width
            } else {
                width
            };
            let breakable = rows[r].last().is_some_and(|prev| match prev {
                EffectPart::Text { text, .. } => text.ends_with(' '),
                _ => false,
            });
            if breakable && used + atom_width(&atom, true) > max_w {
                rows.push(Vec::new());
                r += 1;
                used = 0.0;
            }
            used += atom_width(&atom, false);
            rows[r].push(atom);
        }

        for row in rows {
            let baseline = y + (visual as f32) * line_h + px * 0.35;
            let mut cx = x;
            for atom in row {
                match atom {
                    EffectPart::Text { text, style } => {
                        let font = if style.bold {
                            &fonts.bold
                        } else {
                            &fonts.regular
                        };
                        let color = if style.gold { gold } else { white };
                        canvas.draw_text_baseline(font, px, cx.round(), baseline.round(), color, &text);
                        let w = measure_advance(font, px, &text);
                        if style.underline {
                            let uw = measure_advance(font, px, text.trim_end());
                            canvas.fill_rect(
                                cx.floor(),
                                (baseline + px * 0.12).floor(),
                                uw.max(1.0),
                                3.0,
                                color,
                            );
                        }
                        cx += w;
                    }
                    EffectPart::Icon { glyph, scale } => {
                        let size = px * scale;
                        let mut buf = [0u8; 4];
                        let s = glyph.encode_utf8(&mut buf);
                        canvas.draw_text_baseline(
                            icon_font,
                            size,
                            cx.round(),
                            (baseline - 4.0 + (size - px) * 0.1).round(),
                            white,
                            s,
                        );
                        cx += measure_advance(icon_font, size, s);
                    }
                    EffectPart::Number { glyph } => {
                        let size = px * 1.3;
                        let mut buf = [0u8; 4];
                        let s = glyph.encode_utf8(&mut buf);
                        canvas.draw_text_baseline(
                            circled_font,
                            size,
                            cx.round(),
                            (baseline + px * 0.12).round(),
                            white,
                            s,
                        );
                        cx += measure_advance(circled_font, size, s);
                    }
                }
            }
            visual += 1;
        }
    }
}
