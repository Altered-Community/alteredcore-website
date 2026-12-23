use crate::error::DeckImageError;
use crate::fonts::{cap_height, css_px_to_scale};
use ab_glyph::{Font, FontArc, ScaleFont};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::{self, FilterType};
use image::{ColorType, RgbaImage};
use tiny_skia::{
    Color, FillRule, GradientStop, LinearGradient, Paint, PathBuilder, Pixmap, Point,
    PremultipliedColorU8, Rect, SpreadMode, Transform,
};

/// Convert GD alpha (`0` opaque .. `127` transparent) to standard 8-bit alpha (`255` opaque .. `0` transparent).
pub fn gd_alpha_to_u8(gd_alpha: u8) -> u8 {
    let clamped = gd_alpha.min(127);
    (((127 - u32::from(clamped)) as f32 / 127.0) * 255.0).round() as u8
}

/// Premultiplied RGBA canvas powered by `tiny-skia` with anti-aliased vector shapes,
/// linear gradients, `ab_glyph` text rasterization, and `image` raster compositing.
pub struct Canvas {
    pixmap: Pixmap,
}

impl Canvas {
    pub fn new(width: u32, height: u32) -> Result<Self, DeckImageError> {
        let pixmap =
            Pixmap::new(width, height).ok_or(DeckImageError::CanvasAlloc { width, height })?;
        Ok(Self { pixmap })
    }

    pub fn width(&self) -> u32 {
        self.pixmap.width()
    }

    pub fn height(&self) -> u32 {
        self.pixmap.height()
    }

    /// Draws an axis-aligned filled rectangle (pixel coordinates).
    pub fn fill_rect(&mut self, x: f32, y: f32, w: f32, h: f32, rgba: [u8; 4]) {
        if w <= 0.0 || h <= 0.0 || rgba[3] == 0 {
            return;
        }
        let Some(rect) = Rect::from_xywh(x, y, w, h) else {
            return;
        };
        let mut paint = Paint::default();
        paint.set_color(Color::from_rgba8(rgba[0], rgba[1], rgba[2], rgba[3]));
        paint.anti_alias = false;
        self.pixmap
            .fill_rect(rect, &paint, Transform::identity(), None);
    }

    /// Draws an anti-aliased rounded rectangle (pixel coordinates).
    pub fn fill_rounded_rect(&mut self, x: f32, y: f32, w: f32, h: f32, r: f32, rgba: [u8; 4]) {
        if w <= 0.0 || h <= 0.0 || rgba[3] == 0 {
            return;
        }
        let r = r.max(0.0).min(w / 2.0).min(h / 2.0);
        if r <= 0.0 {
            self.fill_rect(x, y, w, h, rgba);
            return;
        }
        // Standard cubic Bezier approximation for quarter circle: k = 4/3 * (sqrt(2) - 1)
        const K: f32 = 0.552_284_8;
        let c = r * K;
        let x2 = x + w;
        let y2 = y + h;

        let mut pb = PathBuilder::new();
        pb.move_to(x + r, y);
        pb.line_to(x2 - r, y);
        pb.cubic_to(x2 - r + c, y, x2, y + r - c, x2, y + r);
        pb.line_to(x2, y2 - r);
        pb.cubic_to(x2, y2 - r + c, x2 - r + c, y2, x2 - r, y2);
        pb.line_to(x + r, y2);
        pb.cubic_to(x + r - c, y2, x, y2 - r + c, x, y2 - r);
        pb.line_to(x, y + r);
        pb.cubic_to(x, y + r - c, x + r - c, y, x + r, y);
        pb.close();

        if let Some(path) = pb.finish() {
            let mut paint = Paint::default();
            paint.set_color(Color::from_rgba8(rgba[0], rgba[1], rgba[2], rgba[3]));
            paint.anti_alias = true;
            self.pixmap.fill_path(
                &path,
                &paint,
                FillRule::Winding,
                Transform::identity(),
                None,
            );
        }
    }

    /// Draws a horizontal fade of `rgb` from transparent at `x` to opaque at `x + w`
    /// (used for the hero portrait fade into the faction banner).
    pub fn fill_horizontal_fade(&mut self, x: f32, y: f32, w: f32, h: f32, rgb: [u8; 3]) {
        if w <= 0.0 || h <= 0.0 {
            return;
        }
        let Some(rect) = Rect::from_xywh(x, y, w, h) else {
            return;
        };
        let Some(shader) = LinearGradient::new(
            Point::from_xy(x, y),
            Point::from_xy(x + w, y),
            vec![
                GradientStop::new(0.0, Color::from_rgba8(rgb[0], rgb[1], rgb[2], 0)),
                GradientStop::new(1.0, Color::from_rgba8(rgb[0], rgb[1], rgb[2], 255)),
            ],
            SpreadMode::Pad,
            Transform::identity(),
        ) else {
            return;
        };
        let mut paint = Paint {
            shader,
            anti_alias: false,
            ..Paint::default()
        };
        paint.blend_mode = tiny_skia::BlendMode::SourceOver;
        self.pixmap
            .fill_rect(rect, &paint, Transform::identity(), None);
    }

    /// Draws `text` at exact baseline `(x, baseline_y)` in pixel coordinates.
    pub fn draw_text_baseline(
        &mut self,
        font: &FontArc,
        css_px: f32,
        x: f32,
        baseline_y: f32,
        rgba: [u8; 4],
        text: &str,
    ) {
        if text.is_empty() || css_px <= 0.0 || rgba[3] == 0 {
            return;
        }
        let scale = css_px_to_scale(font, css_px);
        let scaled = font.as_scaled(scale);
        let width = self.pixmap.width() as i32;
        let height = self.pixmap.height() as i32;
        let pixels = self.pixmap.pixels_mut();

        let cr = f32::from(rgba[0]);
        let cg = f32::from(rgba[1]);
        let cb = f32::from(rgba[2]);
        let ca = f32::from(rgba[3]) / 255.0;

        let mut pen_x = x;
        let mut prev_gid = None;

        for ch in text.chars() {
            let gid = scaled.glyph_id(ch);
            if let Some(prev) = prev_gid {
                pen_x += scaled.kern(prev, gid);
            }
            let glyph = gid.with_scale_and_position(scale, ab_glyph::point(pen_x, baseline_y));
            if let Some(outlined) = font.outline_glyph(glyph) {
                let bounds = outlined.px_bounds();
                let bx = bounds.min.x.floor() as i32;
                let by = bounds.min.y.floor() as i32;
                outlined.draw(|gx, gy, cov| {
                    let px = bx + gx as i32;
                    let py = by + gy as i32;
                    if px < 0 || py < 0 || px >= width || py >= height {
                        return;
                    }
                    let alpha = cov.clamp(0.0, 1.0) * ca;
                    if alpha <= 0.001 {
                        return;
                    }
                    let idx = (py as usize) * (width as usize) + (px as usize);
                    pixels[idx] = blend_source_over_premul(pixels[idx], cr, cg, cb, alpha);
                });
            }
            pen_x += scaled.h_advance(gid);
            prev_gid = Some(gid);
        }
    }

    /// Draws `text` with the top of its cap height (`'H'`) at `top_y`, returning the baseline `y`.
    pub fn draw_text_top(
        &mut self,
        font: &FontArc,
        css_px: f32,
        x: f32,
        top_y: f32,
        rgba: [u8; 4],
        text: &str,
    ) -> f32 {
        let cap = cap_height(font, css_px);
        let baseline = top_y + cap;
        self.draw_text_baseline(font, css_px, x, baseline, rgba, text);
        baseline
    }

    /// Blends a straight-alpha `RgbaImage` onto the canvas at `(dst_x, dst_y)`.
    pub fn blend_rgba_image(&mut self, src: &RgbaImage, dst_x: i32, dst_y: i32) {
        let canvas_w = self.pixmap.width() as i32;
        let canvas_h = self.pixmap.height() as i32;
        let src_w = src.width() as i32;
        let src_h = src.height() as i32;

        let x_start = 0.max(-dst_x);
        let y_start = 0.max(-dst_y);
        let x_end = src_w.min(canvas_w - dst_x);
        let y_end = src_h.min(canvas_h - dst_y);
        if x_start >= x_end || y_start >= y_end {
            return;
        }

        let pixels = self.pixmap.pixels_mut();
        let raw_src = src.as_raw();
        let src_stride = src_w as usize * 4;

        for sy in y_start..y_end {
            let dy = (dst_y + sy) as usize;
            let row_offset = sy as usize * src_stride;
            for sx in x_start..x_end {
                let off = row_offset + sx as usize * 4;
                let sa = raw_src[off + 3];
                if sa == 0 {
                    continue;
                }
                let dx = (dst_x + sx) as usize;
                let dst_idx = dy * (canvas_w as usize) + dx;
                if sa == 255 {
                    pixels[dst_idx] = PremultipliedColorU8::from_rgba(
                        raw_src[off],
                        raw_src[off + 1],
                        raw_src[off + 2],
                        255,
                    )
                    .unwrap_or(pixels[dst_idx]);
                } else {
                    let alpha = f32::from(sa) / 255.0;
                    pixels[dst_idx] = blend_source_over_premul(
                        pixels[dst_idx],
                        f32::from(raw_src[off]),
                        f32::from(raw_src[off + 1]),
                        f32::from(raw_src[off + 2]),
                        alpha,
                    );
                }
            }
        }
    }

    /// Converts the premultiplied canvas into a straight-alpha `RgbaImage`.
    pub fn to_rgba_image(&self) -> RgbaImage {
        let w = self.pixmap.width();
        let h = self.pixmap.height();
        let mut out = vec![0u8; (w as usize) * (h as usize) * 4];
        let (chunks, _) = out.as_chunks_mut::<4>();
        for (dst, px) in chunks.iter_mut().zip(self.pixmap.pixels()) {
            let a = px.alpha();
            if a == 255 {
                dst[0] = px.red();
                dst[1] = px.green();
                dst[2] = px.blue();
                dst[3] = 255;
            } else if a == 0 {
                dst.fill(0);
            } else {
                let inv = 255.0 / f32::from(a);
                dst[0] = (f32::from(px.red()) * inv).round().clamp(0.0, 255.0) as u8;
                dst[1] = (f32::from(px.green()) * inv).round().clamp(0.0, 255.0) as u8;
                dst[2] = (f32::from(px.blue()) * inv).round().clamp(0.0, 255.0) as u8;
                dst[3] = a;
            }
        }
        RgbaImage::from_raw(w, h, out).expect("pixmap dimensions match RgbaImage buffer")
    }

    /// Encodes the canvas as a baseline RGB JPEG with quality `1..=100`.
    pub fn encode_jpeg(&self, quality: u8) -> Result<Vec<u8>, DeckImageError> {
        let w = self.pixmap.width();
        let h = self.pixmap.height();
        let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
        for px in self.pixmap.pixels() {
            let a = px.alpha();
            if a == 255 {
                rgb.push(px.red());
                rgb.push(px.green());
                rgb.push(px.blue());
            } else if a == 0 {
                rgb.extend_from_slice(&[255, 255, 255]);
            } else {
                // Composite over white if partially transparent.
                let inv = 255 - a;
                rgb.push(px.red().saturating_add(inv));
                rgb.push(px.green().saturating_add(inv));
                rgb.push(px.blue().saturating_add(inv));
            }
        }
        let mut out = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100));
        encoder
            .encode(&rgb, w, h, ColorType::Rgb8.into())
            .map_err(|e| DeckImageError::JpegEncode(e.to_string()))?;
        Ok(out)
    }
}

#[inline]
fn blend_source_over_premul(
    dst: PremultipliedColorU8,
    src_r: f32,
    src_g: f32,
    src_b: f32,
    src_a: f32,
) -> PremultipliedColorU8 {
    let inv_a = 1.0 - src_a;
    let out_a = (255.0 * src_a + f32::from(dst.alpha()) * inv_a)
        .round()
        .clamp(0.0, 255.0) as u8;
    let out_r = (src_r * src_a + f32::from(dst.red()) * inv_a)
        .round()
        .clamp(0.0, f32::from(out_a)) as u8;
    let out_g = (src_g * src_a + f32::from(dst.green()) * inv_a)
        .round()
        .clamp(0.0, f32::from(out_a)) as u8;
    let out_b = (src_b * src_a + f32::from(dst.blue()) * inv_a)
        .round()
        .clamp(0.0, f32::from(out_a)) as u8;
    PremultipliedColorU8::from_rgba(out_r, out_g, out_b, out_a).unwrap_or(dst)
}

/// Decodes PNG, JPEG, or WebP bytes into an `RgbaImage`.
pub fn decode_image_bytes(bytes: &[u8]) -> Option<RgbaImage> {
    if bytes.is_empty() {
        return None;
    }
    image::load_from_memory(bytes).ok().map(|img| img.to_rgba8())
}

/// Resizes `src` to `dst_w x dst_h` using cover crop on fractional `region = [x, y, w, h]`,
/// then applies 1px anti-aliased rounded corners (exact port of `deckImageThumb` + `deckImageRoundCorners`).
pub fn make_cover_thumb(
    src: &RgbaImage,
    dst_w: u32,
    dst_h: u32,
    radius: u32,
    region: [f32; 4],
    center_y: bool,
) -> RgbaImage {
    let dst_w = dst_w.max(1);
    let dst_h = dst_h.max(1);
    let radius = radius.min(dst_w / 2).min(dst_h / 2);

    let src_w = src.width();
    let src_h = src.height();
    if src_w == 0 || src_h == 0 {
        return RgbaImage::new(dst_w, dst_h);
    }

    let rx = ((src_w as f32 * region[0]).round() as i64).clamp(0, (src_w - 1) as i64) as u32;
    let ry = ((src_h as f32 * region[1]).round() as i64).clamp(0, (src_h - 1) as i64) as u32;
    let sw = ((src_w as f32 * region[2]).round() as i64).clamp(1, (src_w - rx) as i64) as u32;
    let sh = ((src_h as f32 * region[3]).round() as i64).clamp(1, (src_h - ry) as i64) as u32;

    let scale = (dst_w as f64 / sw as f64).max(dst_h as f64 / sh as f64);
    let cw = ((dst_w as f64 / scale).round() as u32).clamp(1, sw);
    let ch = ((dst_h as f64 / scale).round() as u32).clamp(1, sh);

    let crop_x = rx + (sw.saturating_sub(cw)) / 2;
    let crop_y = if center_y {
        ry + (sh.saturating_sub(ch)) / 2
    } else {
        ry
    };

    let mut thumb = if crop_x == 0 && crop_y == 0 && cw == src_w && ch == src_h {
        if src_w == dst_w && src_h == dst_h {
            src.clone()
        } else {
            imageops::resize(src, dst_w, dst_h, FilterType::Triangle)
        }
    } else {
        let cropped = imageops::crop_imm(src, crop_x, crop_y, cw, ch).to_image();
        if cw == dst_w && ch == dst_h {
            cropped
        } else {
            imageops::resize(&cropped, dst_w, dst_h, FilterType::Triangle)
        }
    };
    if radius > 0 {
        round_corners_aa(&mut thumb, radius);
    }
    thumb
}

/// Applies 1px anti-aliased quarter-circle corner masking (exact port of `deckImageRoundCorners`).
pub fn round_corners_aa(img: &mut RgbaImage, radius: u32) {
    let w = img.width();
    let h = img.height();
    let radius = radius.min(w / 2).min(h / 2);
    if radius == 0 {
        return;
    }
    let r = radius as f32;
    for dy in 0..radius {
        for dx in 0..radius {
            let fx = r - dx as f32 - 0.5;
            let fy = r - dy as f32 - 0.5;
            let dist = (fx * fx + fy * fy).sqrt() - r;
            if dist <= -1.0 {
                continue;
            }
            let cover = (-dist).clamp(0.0, 1.0);
            for (px, py) in [
                (dx, dy),
                (w - 1 - dx, dy),
                (dx, h - 1 - dy),
                (w - 1 - dx, h - 1 - dy),
            ] {
                let pixel = img.get_pixel_mut(px, py);
                pixel.0[3] = (f32::from(pixel.0[3]) * cover).round().clamp(0.0, 255.0) as u8;
            }
        }
    }
}

/// Resizes `src` to width `target_w` (keeping aspect ratio, optionally bounded by `max_h`),
/// optionally tints RGB to white (preserving alpha), and blends centered at `(cx, cy)`
/// (exact port of `deckUniquePaste`).
pub fn paste_image_centered(
    canvas: &mut Canvas,
    src: &RgbaImage,
    cx: f32,
    cy: f32,
    target_w: f32,
    max_h: Option<f32>,
    white_tint: bool,
) {
    if target_w <= 0.0 || src.width() == 0 || src.height() == 0 {
        return;
    }
    let mut w = target_w;
    let mut h = w * (src.height() as f32) / (src.width() as f32);
    if let Some(mh) = max_h
        && mh > 0.0
        && h > mh
    {
        w = w * mh / h;
        h = mh;
    }
    let dst_w = (w.round() as u32).max(1);
    let dst_h = (h.round() as u32).max(1);
    let dst_x = (cx - dst_w as f32 / 2.0).round() as i32;
    let dst_y = (cy - dst_h as f32 / 2.0).round() as i32;
    if dst_w == src.width() && dst_h == src.height() && !white_tint {
        canvas.blend_rgba_image(src, dst_x, dst_y);
        return;
    }
    let mut resized = if dst_w == src.width() && dst_h == src.height() {
        src.clone()
    } else {
        imageops::resize(src, dst_w, dst_h, FilterType::Triangle)
    };
    if white_tint {
        for px in resized.pixels_mut() {
            px.0[0] = 255;
            px.0[1] = 255;
            px.0[2] = 255;
        }
    }
    canvas.blend_rgba_image(&resized, dst_x, dst_y);
}
