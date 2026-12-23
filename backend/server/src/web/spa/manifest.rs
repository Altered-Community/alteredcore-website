use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::Deserialize;
use serde_json::Value;

use super::spa_shell_safe_path;

/// Inline density script matching `design-system/php/ui.php::dsDensityScript()`.
pub fn ds_density_script() -> &'static str {
    "(function(){var r=document.documentElement,c=matchMedia('(pointer: coarse)'),w=matchMedia('(max-width: 767.98px)');function s(){r.setAttribute('data-density',c.matches||w.matches?'touch':'pointer');}s();c.addEventListener('change',s);w.addEventListener('change',s);}());"
}

/// Public URL of a file under `design-system/` with `?v=<mtime>` cache busting.
pub fn ds_url(static_dir: &Path, base_url: &str, rel: &str) -> String {
    let file = static_dir.join("design-system").join(rel);
    let version = file_mtime_secs(&file)
        .map(|t| format!("?v={t}"))
        .unwrap_or_default();
    format!("{base_url}/design-system/{rel}{version}")
}

pub(super) fn file_mtime_secs(path: &Path) -> Option<u64> {
    std::fs::metadata(path)
        .ok()?
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_secs())
}

/// Component CSS files under `design-system/css/components/*.css` in sorted order.
pub fn ds_component_files(static_dir: &Path) -> Vec<String> {
    let dir = static_dir.join("design-system/css/components");
    let mut files = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.is_file()
                && p.extension().and_then(|e| e.to_str()) == Some("css")
                && let Some(name) = p.file_name().and_then(|n| n.to_str())
            {
                files.push(format!("css/components/{name}"));
            }
        }
    }
    files.sort();
    files
}

/// Document stylesheets loaded in `<head>` for the Angular 22 SPA (no Bootstrap).
pub fn spa_shell_document_stylesheets(static_dir: &Path) -> Vec<String> {
    build_spa_shell_document_stylesheets(&ds_component_files(static_dir))
}

pub(super) fn build_spa_shell_document_stylesheets(component_files: &[String]) -> Vec<String> {
    let mut out = vec![
        "fonts/fonts.css".to_string(),
        "tokens/tokens.css".to_string(),
        "css/base.css".to_string(),
    ];
    out.extend(component_files.iter().cloned());
    out.push("icons/fa-shim.css".to_string());
    out
}

/// Read a CSS custom property from `design-system/tokens/tokens.css`, delegating to `content_html::ds_token`.
pub fn ds_token(static_dir: &Path, name: &str, theme: &str) -> Option<String> {
    let path = static_dir.join("design-system/tokens/tokens.css");
    let css = std::fs::read_to_string(path).ok()?;
    content_html::ds_token(&css, name, theme)
}

pub fn resolve_css_token(
    raw_css: &str,
    name: &str,
    theme: &str,
    _visited: &mut HashSet<String>,
) -> Option<String> {
    content_html::ds_token(raw_css, name, theme)
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AppManifest {
    pub error: Option<String>,
    pub assets_url: String,
    pub js: Vec<String>,
    pub css: Vec<String>,
    pub card_fonts_css: Vec<String>,
    pub preload: HashMap<String, Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreloadLink {
    pub href: String,
    pub as_kind: &'static str,
}

#[derive(Debug, Deserialize)]
struct RawManifestFile {
    #[serde(default)]
    base: Option<String>,
    #[serde(default)]
    js: Vec<Value>,
    #[serde(default)]
    css: Vec<Value>,
    #[serde(default, rename = "cardFontsCss")]
    card_fonts_css: Vec<Value>,
    #[serde(default)]
    preload: HashMap<String, Vec<Value>>,
}

/// Read and validate `frontend/dist/app-manifest.json` (exact port of `spaReadAppManifest`).
pub fn read_app_manifest(manifest_file: &Path, base_url: &str) -> AppManifest {
    if !manifest_file.is_file() {
        return AppManifest {
            error: Some("build manifest not found (frontend/dist/app-manifest.json)".into()),
            ..Default::default()
        };
    }
    let Ok(raw) = std::fs::read_to_string(manifest_file) else {
        return AppManifest {
            error: Some("invalid build manifest".into()),
            ..Default::default()
        };
    };
    let Ok(m) = serde_json::from_str::<RawManifestFile>(&raw) else {
        return AppManifest {
            error: Some("invalid build manifest".into()),
            ..Default::default()
        };
    };
    if m.js.is_empty() {
        return AppManifest {
            error: Some("invalid build manifest".into()),
            ..Default::default()
        };
    }

    let raw_sub = m.base.as_deref().unwrap_or("browser/");
    let sub_base = raw_sub.replace('\\', "/").trim_matches('/').to_string();
    if !sub_base.is_empty() && spa_shell_safe_path(&sub_base).is_none() {
        return AppManifest {
            error: Some("invalid base path".into()),
            ..Default::default()
        };
    }

    let assets_url = format!(
        "{}/frontend/dist/{}",
        base_url.trim_end_matches('/'),
        if sub_base.is_empty() {
            String::new()
        } else {
            format!("{sub_base}/")
        }
    );

    let parse_list = |items: &[Value], key: &str| -> Result<Vec<String>, String> {
        let mut out = Vec::with_capacity(items.len());
        for item in items {
            let Some(s) = item.as_str() else {
                return Err(format!("invalid file in build manifest ({key})"));
            };
            let Some(safe) = spa_shell_safe_path(s) else {
                return Err(format!("invalid file in build manifest ({key})"));
            };
            out.push(format!("{assets_url}{safe}"));
        }
        Ok(out)
    };

    let js = match parse_list(&m.js, "js") {
        Ok(v) => v,
        Err(e) => return AppManifest { error: Some(e), ..Default::default() },
    };
    let css = match parse_list(&m.css, "css") {
        Ok(v) => v,
        Err(e) => return AppManifest { error: Some(e), ..Default::default() },
    };
    let card_fonts_css = match parse_list(&m.card_fonts_css, "cardFontsCss") {
        Ok(v) => v,
        Err(e) => return AppManifest { error: Some(e), ..Default::default() },
    };

    let mut preload: HashMap<String, Vec<String>> = HashMap::new();
    for (k, list) in m.preload {
        let mut urls = Vec::new();
        for item in list {
            if let Some(s) = item.as_str()
                && s.ends_with(".js")
                && let Some(safe) = spa_shell_safe_path(s)
            {
                urls.push(format!("{assets_url}{safe}"));
            }
        }
        if !urls.is_empty() {
            preload.insert(k, urls);
        }
    }

    AppManifest {
        error: None,
        assets_url,
        js,
        css,
        card_fonts_css,
        preload,
    }
}

/// Compute deduplicated `<link rel="modulepreload">` and style preloads (exact port of `spaShellPreloads`).
pub fn shell_preloads(manifest: &AppManifest, ui_lang: &str) -> Vec<PreloadLink> {
    if manifest.error.is_some() {
        return Vec::new();
    }
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let lang_key = format!("lang:{ui_lang}");
    let sources: [&[String]; 3] = [
        &manifest.js,
        manifest.preload.get("*").map(Vec::as_slice).unwrap_or(&[]),
        manifest
            .preload
            .get(&lang_key)
            .map(Vec::as_slice)
            .unwrap_or(&[]),
    ];
    for list in sources {
        for href in list {
            if seen.insert(href.clone()) {
                out.push(PreloadLink {
                    href: href.clone(),
                    as_kind: "module",
                });
            }
        }
    }
    for href in &manifest.css {
        out.push(PreloadLink {
            href: href.clone(),
            as_kind: "style",
        });
    }
    out
}

pub(super) fn is_uniques_format_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 32
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b'-'))
}

/// Minimal header-only PNG/GIF/WebP dimension reader for `logoWidth`/`logoHeight`.
pub(super) fn read_local_logo_dimensions(
    static_dir: &Path,
    raw_logo: &str,
) -> (Option<u32>, Option<u32>) {
    if raw_logo.is_empty() || raw_logo.starts_with("http://") || raw_logo.starts_with("https://") {
        return (None, None);
    }
    let Some(safe_rel) = spa_shell_safe_path(raw_logo.trim_start_matches('/')) else {
        return (None, None);
    };
    let Ok(bytes) = std::fs::read(static_dir.join(safe_rel)) else {
        return (None, None);
    };
    // PNG: signature + IHDR width/height at offsets 16..24
    if bytes.len() >= 24 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        if w > 0 && h > 0 {
            return (Some(w), Some(h));
        }
    }
    // GIF: GIF87a / GIF89a width/height at offsets 6..10
    if bytes.len() >= 10 && (&bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a") {
        let w = u16::from_le_bytes([bytes[6], bytes[7]]) as u32;
        let h = u16::from_le_bytes([bytes[8], bytes[9]]) as u32;
        if w > 0 && h > 0 {
            return (Some(w), Some(h));
        }
    }
    (None, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn css_token_resolver_resolves_var_chains_and_dark_overrides() {
        let css = r#"
/* comment with --ac-header-bg: #ff0000; */
:root {
  --ac-color-primary: #1868d0;
  --ac-header-bg: var(--ac-color-primary);
}
:root[data-theme='dark'] {
  --ac-color-primary: #0a2a5e;
}
"#;
        assert_eq!(
            resolve_css_token(css, "--ac-header-bg", "light", &mut HashSet::new()).as_deref(),
            Some("#1868d0")
        );
        assert_eq!(
            resolve_css_token(css, "--ac-header-bg", "dark", &mut HashSet::new()).as_deref(),
            Some("#0a2a5e")
        );
    }

    #[test]
    fn manifest_reading_and_preloads_match_php_tests() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("app-manifest.json");
        std::fs::write(
            &file,
            r#"{
                "version": 2,
                "base": "browser/",
                "js": ["polyfills-A.js", "main-B.js"],
                "css": ["app.css?v=1"],
                "cardFontsCss": ["card-fonts.css?v=2"],
                "preload": {
                    "*": ["chunk-shared.js"],
                    "lang:en": ["chunk-shared.js", "chunk-en.js", "../bad.js", "style.css"]
                }
            }"#,
        )
        .unwrap();

        let m = read_app_manifest(&file, "");
        assert!(m.error.is_none());
        assert_eq!(
            m.js,
            vec![
                "/frontend/dist/browser/polyfills-A.js",
                "/frontend/dist/browser/main-B.js"
            ]
        );
        let en = shell_preloads(&m, "en");
        let hrefs: Vec<&str> = en.iter().map(|p| p.href.as_str()).collect();
        assert_eq!(
            hrefs,
            vec![
                "/frontend/dist/browser/polyfills-A.js",
                "/frontend/dist/browser/main-B.js",
                "/frontend/dist/browser/chunk-shared.js",
                "/frontend/dist/browser/chunk-en.js",
                "/frontend/dist/browser/app.css?v=1",
            ]
        );

        std::fs::write(&file, r#"{"version":2,"js":["../evil.js"]}"#).unwrap();
        assert!(read_app_manifest(&file, "").error.is_some());
    }
}
