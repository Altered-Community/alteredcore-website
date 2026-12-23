use std::io::Cursor;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use chrono::Utc;
use image::ImageFormat;
use rand::RngCore;
use regex::Regex;

use super::{UPLOAD_MAX_SIZE, UPLOAD_MAX_WEBP_WIDTH};

/// Validate a media folder name (`^[a-z0-9][a-z0-9_-]{0,49}$`, excluding `p_*` plugin dirs).
pub fn is_valid_media_folder_name(name: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"^[a-z0-9][a-z0-9_-]{0,49}$").unwrap());
    re.is_match(name) && !name.starts_with("p_")
}

/// Validate a stored relative upload path (`uploads/<subfolder>/<file>`), matching
/// `admin/includes/security-helpers.php::adminValidateUploadPath()`.
pub fn validate_upload_path(
    raw: &str,
    uploads_dir: &Path,
    allowed_subfolders: &[&str],
    allowed_exts: &[&str],
    must_exist: bool,
) -> Option<String> {
    let path = raw.trim().trim_start_matches('/');
    if path.is_empty()
        || path.contains("..")
        || path.contains("//")
        || path.contains('\\')
        || path.bytes().any(|b| b <= 0x1f || b == 0x7f)
    {
        return None;
    }
    static PATH_RE: OnceLock<Regex> = OnceLock::new();
    let re = PATH_RE.get_or_init(|| Regex::new(r"^uploads/[a-zA-Z0-9/_.-]+$").unwrap());
    if !re.is_match(path) {
        return None;
    }

    let rel_after_uploads = path.strip_prefix("uploads/")?;
    let segments: Vec<&str> = rel_after_uploads.split('/').collect();
    if segments.len() < 2 {
        return None;
    }
    for seg in &segments {
        if seg.is_empty() || seg.starts_with('.') {
            return None;
        }
    }
    let subfolder = segments[0];
    if !allowed_subfolders.is_empty() && !allowed_subfolders.contains(&subfolder) {
        return None;
    }

    let filename = *segments.last()?;
    let ext = filename.rsplit_once('.')?.1.to_ascii_lowercase();
    if !allowed_exts.iter().any(|e| *e == ext) {
        return None;
    }

    if must_exist {
        let base_real = std::fs::canonicalize(uploads_dir).ok()?;
        let candidate = uploads_dir.join(rel_after_uploads);
        let file_real = std::fs::canonicalize(&candidate).ok()?;
        if !file_real.is_file() {
            return None;
        }
        if !file_real.starts_with(&base_real) {
            return None;
        }
        if !allowed_subfolders.is_empty() {
            let allowed_base = std::fs::canonicalize(uploads_dir.join(subfolder)).ok()?;
            if !file_real.starts_with(&allowed_base) {
                return None;
            }
        }
    }

    Some(path.to_string())
}

/// Safely unlink a file confined inside `uploads/<allowed_subfolder>/`, preventing traversal/symlink escape.
pub fn safe_unlink_upload(
    raw: &str,
    uploads_dir: &Path,
    allowed_subfolders: &[&str],
    allowed_exts: &[&str],
) -> bool {
    let Some(validated) =
        validate_upload_path(raw, uploads_dir, allowed_subfolders, allowed_exts, false)
    else {
        return false;
    };
    let Some(rel) = validated.strip_prefix("uploads/") else {
        return false;
    };
    let target = uploads_dir.join(rel);
    // Reject symlinks directly without following them
    let Ok(meta) = std::fs::symlink_metadata(&target) else {
        return false;
    };
    if meta.file_type().is_symlink() || !meta.is_file() {
        return false;
    }
    let Ok(base_real) = std::fs::canonicalize(uploads_dir) else {
        return false;
    };
    let Ok(parent_real) = target
        .parent()
        .ok_or(())
        .and_then(|p| std::fs::canonicalize(p).map_err(|_| ()))
    else {
        return false;
    };
    if !parent_real.starts_with(&base_real) {
        return false;
    }
    std::fs::remove_file(&target).is_ok()
}

/// Verify a path segment has no path separators or traversal.
pub fn is_safe_filename(name: &str) -> bool {
    if name.is_empty()
        || name.starts_with('.')
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || name.bytes().any(|b| b <= 0x1f || b == 0x7f)
    {
        return false;
    }
    let mut comps = Path::new(name).components();
    matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none()
}

/// Validate a raster image buffer (JPEG/PNG/WebP/GIF, <= 5 MiB) with a single full decode,
/// returning `(decoded_image, format, extension)` or a validation error message.
pub fn validate_raster_image(
    bytes: &[u8],
) -> Result<(image::DynamicImage, ImageFormat, &'static str), String> {
    if bytes.is_empty() {
        return Err("Empty file.".to_string());
    }
    if bytes.len() > UPLOAD_MAX_SIZE {
        return Err("Image too large (max 5 MB).".to_string());
    }
    let fmt = image::guess_format(bytes)
        .map_err(|_| "Unsupported format (JPG, PNG, WebP, GIF).".to_string())?;
    let ext = match fmt {
        ImageFormat::Jpeg => "jpg",
        ImageFormat::Png => "png",
        ImageFormat::WebP => "webp",
        ImageFormat::Gif => "gif",
        _ => return Err("Unsupported format (JPG, PNG, WebP, GIF).".to_string()),
    };
    // Fully decode once to verify valid image payload and reuse for WebP encoding.
    let img = image::load_from_memory_with_format(bytes, fmt)
        .map_err(|_| "Corrupted or invalid image file.".to_string())?;
    Ok((img, fmt, ext))
}

/// Save an already-decoded validated raster image into `dest_dir` converting to WebP (max width 1400px),
/// falling back to the original raw bytes on encoder failure. Returns `(filename, written_bytes)`.
pub fn save_raster_as_webp(
    mut img: image::DynamicImage,
    bytes: &[u8],
    orig_ext: &str,
    dest_dir: &Path,
    basename: &str,
) -> Result<(String, usize), String> {
    std::fs::create_dir_all(dest_dir)
        .map_err(|_| "Could not create upload directory.".to_string())?;

    if img.width() > UPLOAD_MAX_WEBP_WIDTH {
        let new_h = ((img.height() as u64 * UPLOAD_MAX_WEBP_WIDTH as u64)
            / img.width().max(1) as u64)
            .max(1) as u32;
        img = img.resize_exact(
            UPLOAD_MAX_WEBP_WIDTH,
            new_h,
            image::imageops::FilterType::Triangle,
        );
    }
    let mut buf = Cursor::new(Vec::new());
    if img.write_to(&mut buf, ImageFormat::WebP).is_ok() {
        let out = buf.into_inner();
        let filename = format!("{basename}.webp");
        let path = dest_dir.join(&filename);
        if std::fs::write(&path, &out).is_ok() {
            return Ok((filename, out.len()));
        }
    }

    let filename = format!("{basename}.{orig_ext}");
    let path = dest_dir.join(&filename);
    std::fs::write(&path, bytes).map_err(|_| "Could not save uploaded file.".to_string())?;
    Ok((filename, bytes.len()))
}

/// Validate, resize, WebP-encode, and save a raster upload off Tokio's async worker threads.
/// Returns `Err((true, msg))` for client validation errors or `Err((false, msg))` for I/O errors.
pub async fn validate_and_save_raster_webp(
    bytes: Vec<u8>,
    dest_dir: PathBuf,
    basename: String,
) -> Result<(String, usize), (bool, String)> {
    tokio::task::spawn_blocking(move || {
        let (img, _fmt, ext) = validate_raster_image(&bytes).map_err(|msg| (true, msg))?;
        save_raster_as_webp(img, &bytes, ext, &dest_dir, &basename).map_err(|msg| (false, msg))
    })
    .await
    .map_err(|_| (false, "Could not process uploaded image.".to_string()))?
}

/// Generate a collision-resistant timestamp + 8-hex-char upload basename (`YYYYMMDD_HHMMSS_xxxxxxxx`).
pub fn random_upload_basename() -> String {
    let mut rnd = [0u8; 4];
    rand::thread_rng().fill_bytes(&mut rnd);
    format!(
        "{}_{}",
        Utc::now().format("%Y%m%d_%H%M%S"),
        hex::encode(rnd)
    )
}

/// Atomic file write (`tmp` sibling + rename) with parent directory creation.
pub fn write_file_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut rnd = [0u8; 6];
    rand::thread_rng().fill_bytes(&mut rnd);
    let file_name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let tmp_path: PathBuf = path.with_file_name(format!(".{file_name}.{}.tmp", hex::encode(rnd)));
    std::fs::write(&tmp_path, bytes)?;
    match std::fs::rename(&tmp_path, path) {
        Ok(()) => Ok(()),
        Err(err) => {
            // On Windows, `rename` fails if destination exists; fall back to overwrite then clean up.
            if path.exists() {
                let write_res = std::fs::write(path, bytes);
                let _ = std::fs::remove_file(&tmp_path);
                write_res
            } else {
                let _ = std::fs::remove_file(&tmp_path);
                Err(err)
            }
        }
    }
}
