use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::UNIX_EPOCH;

use axum::body::Body;
use axum::extract::{Path as AxumPath, RawQuery, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use regex::Regex;

use crate::state::HostState;

const FORBIDDEN_EXTS: &[&str] = &["php", "md", "lock", "log", "bak", "sql", "py", "sh", "env"];
const FONT_EXTS: &[&str] = &["woff", "woff2", "ttf", "otf", "eot"];
const CODE_EXTS: &[&str] = &["css", "js", "mjs"];

/// Safely join a relative URL path under `root`, blocking traversal, dotfiles,
/// backslashes, NUL bytes, symlinks escaping `root`, and forbidden extensions.
pub fn resolve_safe_static_file(root: &Path, rel_path: &str) -> Option<PathBuf> {
    if rel_path.is_empty() || rel_path.contains('\0') || rel_path.contains('\\') {
        return None;
    }
    let mut cleaned = PathBuf::new();
    for seg in rel_path.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." || seg.starts_with('.') {
            return None;
        }
        cleaned.push(seg);
    }
    if cleaned
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return None;
    }
    if let Some(ext) = cleaned.extension().and_then(|e| e.to_str()) {
        let lower = ext.to_ascii_lowercase();
        if FORBIDDEN_EXTS.contains(&lower.as_str()) {
            return None;
        }
    }

    let candidate = root.join(&cleaned);
    let canon_root = std::fs::canonicalize(root).ok()?;
    let canon_file = std::fs::canonicalize(&candidate).ok()?;
    if !canon_file.starts_with(&canon_root) || !canon_file.is_file() {
        return None;
    }
    Some(canon_file)
}

fn compute_etag(len: u64, modified: Option<std::time::SystemTime>) -> String {
    let (secs, nanos) = modified
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| (d.as_secs(), d.subsec_nanos()))
        .unwrap_or((0, 0));
    format!("\"{len:x}-{secs:x}-{nanos:x}\"")
}

fn if_none_match_hit(headers: &HeaderMap, etag: &str) -> bool {
    headers
        .get_all(header::IF_NONE_MATCH)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|s| s.split(','))
        .map(str::trim)
        .any(|candidate| {
            candidate == "*"
                || candidate == etag
                || candidate.strip_prefix("W/").is_some_and(|w| w == etag)
        })
}

#[derive(Clone, Copy, Default)]
struct ServeOptions {
    is_angular_dist: bool,
    allow_font_cors: bool,
    sandbox_svg: bool,
}

fn apply_static_security_headers(headers: &mut HeaderMap, ext: &str, opts: ServeOptions) {
    if opts.allow_font_cors && FONT_EXTS.contains(&ext) {
        headers.insert(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            HeaderValue::from_static("*"),
        );
    }
    if opts.sandbox_svg && ext == "svg" {
        headers.insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("sandbox"),
        );
        headers.insert(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        );
    }
}

async fn serve_from_dir(
    root: PathBuf,
    rel_path: String,
    method: Method,
    headers: HeaderMap,
    query: Option<String>,
    opts: ServeOptions,
) -> Response {
    let Some(file_path) = resolve_safe_static_file(&root, &rel_path) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(meta) = tokio::fs::metadata(&file_path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !meta.is_file() {
        return StatusCode::NOT_FOUND.into_response();
    }

    let file_len = meta.len();
    let etag = compute_etag(file_len, meta.modified().ok());
    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let cache_control =
        compute_cache_control(&rel_path, &ext, query.as_deref(), opts.is_angular_dist);

    if if_none_match_hit(&headers, &etag) {
        let mut resp = Response::new(Body::empty());
        *resp.status_mut() = StatusCode::NOT_MODIFIED;
        if let Ok(ev) = HeaderValue::from_str(&etag) {
            resp.headers_mut().insert(header::ETAG, ev);
        }
        if let Some(cc) = cache_control {
            resp.headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static(cc));
        }
        apply_static_security_headers(resp.headers_mut(), &ext, opts);
        return resp;
    }

    let mime = mime_guess::from_path(&file_path).first_or_octet_stream();
    let body = if method == Method::HEAD || file_len == 0 {
        Body::empty()
    } else {
        let Ok(file) = tokio::fs::File::open(&file_path).await else {
            return StatusCode::NOT_FOUND.into_response();
        };
        Body::new(reqwest::Body::from(file))
    };

    let mut resp = Response::new(body);
    *resp.status_mut() = StatusCode::OK;
    if let Ok(ct) = HeaderValue::from_str(mime.as_ref()) {
        resp.headers_mut().insert(header::CONTENT_TYPE, ct);
    }
    if let Ok(cl) = HeaderValue::from_str(&file_len.to_string()) {
        resp.headers_mut().insert(header::CONTENT_LENGTH, cl);
    }
    if let Ok(ev) = HeaderValue::from_str(&etag) {
        resp.headers_mut().insert(header::ETAG, ev);
    }
    if let Some(cc) = cache_control {
        resp.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static(cc));
    }
    apply_static_security_headers(resp.headers_mut(), &ext, opts);
    resp
}

fn compute_cache_control(
    rel_path: &str,
    ext: &str,
    query: Option<&str>,
    is_angular_dist: bool,
) -> Option<&'static str> {
    if is_angular_dist {
        static HASHED_RE: OnceLock<Regex> = OnceLock::new();
        let re = HASHED_RE.get_or_init(|| {
            Regex::new(r"(?i)^browser/.+-[A-Za-z0-9_-]{8,}\.(?:css|js|mjs|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf)$")
                .expect("valid angular hashed regex")
        });
        if re.is_match(rel_path) {
            return Some("public, max-age=31536000, immutable");
        }
    }
    if FONT_EXTS.contains(&ext) {
        return Some("public, max-age=2592000");
    }
    let has_version = query.is_some_and(|q| {
        q.split('&')
            .any(|pair| pair.starts_with("v=") && pair.len() > 2)
    });
    if has_version && CODE_EXTS.contains(&ext) {
        return Some("public, max-age=604800");
    }
    None
}

pub async fn serve_uploads(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.uploads_dir.clone(),
        rel,
        method,
        headers,
        q,
        ServeOptions {
            sandbox_svg: true,
            ..ServeOptions::default()
        },
    )
    .await
}

pub async fn serve_assets(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.static_dir.join("assets"),
        rel,
        method,
        headers,
        q,
        ServeOptions {
            allow_font_cors: true,
            ..ServeOptions::default()
        },
    )
    .await
}

pub async fn serve_design_system(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.static_dir.join("design-system"),
        rel,
        method,
        headers,
        q,
        ServeOptions {
            allow_font_cors: true,
            ..ServeOptions::default()
        },
    )
    .await
}

pub async fn serve_css(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.static_dir.join("css"),
        rel,
        method,
        headers,
        q,
        ServeOptions::default(),
    )
    .await
}

pub async fn serve_js(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.static_dir.join("js"),
        rel,
        method,
        headers,
        q,
        ServeOptions::default(),
    )
    .await
}

pub async fn serve_frontend_dist(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.static_dir.join("frontend").join("dist"),
        rel,
        method,
        headers,
        q,
        ServeOptions {
            is_angular_dist: true,
            allow_font_cors: true,
            ..ServeOptions::default()
        },
    )
    .await
}

/// Serve booster pack artwork emitted by `GET /api/ownership/boosters-list`
/// from `{site_root}/features/ownership/assets/boosters`.
pub async fn serve_ownership_boosters(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    AxumPath(rel): AxumPath<String>,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state
            .config
            .site_root
            .join("features")
            .join("ownership")
            .join("assets")
            .join("boosters"),
        rel,
        method,
        headers,
        q,
        ServeOptions::default(),
    )
    .await
}

/// Serve only the seeded stack logo (`/docker/stack/reunion-logo.png`) without exposing
/// sibling dev-stack config files (`players-realm.json`, `community-decks.json`).
pub async fn serve_stack_logo(
    State(state): State<Arc<HostState>>,
    method: Method,
    headers: HeaderMap,
    RawQuery(q): RawQuery,
) -> Response {
    serve_from_dir(
        state.config.static_dir.join("docker").join("stack"),
        "reunion-logo.png".to_string(),
        method,
        headers,
        q,
        ServeOptions::default(),
    )
    .await
}

#[cfg(test)]
mod tests {
    use http_body_util::BodyExt;

    use super::*;

    #[test]
    fn safe_static_file_blocks_traversal_dotfiles_and_php() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("logo.webp"), b"webp").unwrap();
        std::fs::write(dir.path().join(".env"), b"SECRET=1").unwrap();
        std::fs::write(dir.path().join("secret.php"), b"<?php").unwrap();
        std::fs::write(dir.path().join("schema.sql"), b"SELECT 1;").unwrap();

        assert!(resolve_safe_static_file(dir.path(), "logo.webp").is_some());
        assert!(resolve_safe_static_file(dir.path(), "../logo.webp").is_none());
        assert!(resolve_safe_static_file(dir.path(), ".env").is_none());
        assert!(resolve_safe_static_file(dir.path(), "secret.php").is_none());
        assert!(resolve_safe_static_file(dir.path(), "schema.sql").is_none());
        assert!(resolve_safe_static_file(dir.path(), "sub\\logo.webp").is_none());
    }

    #[test]
    fn cache_control_headers_match_htaccess() {
        assert_eq!(
            compute_cache_control("fonts/figtree.woff2", "woff2", None, false),
            Some("public, max-age=2592000")
        );
        assert_eq!(
            compute_cache_control("style.css", "css", Some("v=12345"), false),
            Some("public, max-age=604800")
        );
        assert_eq!(
            compute_cache_control("style.css", "css", None, false),
            None
        );
        assert_eq!(
            compute_cache_control("browser/main-G3WUELHR.js", "js", None, true),
            Some("public, max-age=31536000, immutable")
        );
    }

    #[tokio::test]
    async fn streams_file_and_returns_304_on_etag_match() {
        let dir = tempfile::tempdir().unwrap();
        let payload = vec![b'A'; 128 * 1024 + 123];
        std::fs::write(dir.path().join("big.bin"), &payload).unwrap();

        let resp = serve_from_dir(
            dir.path().to_path_buf(),
            "big.bin".into(),
            Method::GET,
            HeaderMap::new(),
            None,
            ServeOptions::default(),
        )
        .await;
        assert_eq!(resp.status(), StatusCode::OK);
        let etag = resp.headers().get(header::ETAG).unwrap().to_str().unwrap().to_string();
        assert_eq!(
            resp.headers().get(header::CONTENT_LENGTH).unwrap().to_str().unwrap(),
            payload.len().to_string()
        );
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(bytes.as_ref(), payload.as_slice());

        let mut inm = HeaderMap::new();
        inm.insert(
            header::IF_NONE_MATCH,
            HeaderValue::from_str(&format!("W/{etag}")).unwrap(),
        );
        let not_mod = serve_from_dir(
            dir.path().to_path_buf(),
            "big.bin".into(),
            Method::GET,
            inm,
            None,
            ServeOptions::default(),
        )
        .await;
        assert_eq!(not_mod.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(not_mod.headers().get(header::ETAG).unwrap(), etag.as_str());
    }

    #[tokio::test]
    async fn design_system_fonts_send_cors_header_on_200_and_304() {
        let dir = tempfile::tempdir().unwrap();
        let fonts = dir.path().join("fonts/figtree");
        std::fs::create_dir_all(&fonts).unwrap();
        std::fs::write(fonts.join("figtree.woff2"), b"wOF2").unwrap();
        std::fs::write(dir.path().join("tokens.css"), b":root{}").unwrap();

        let opts = ServeOptions {
            allow_font_cors: true,
            ..ServeOptions::default()
        };
        let font_resp = serve_from_dir(
            dir.path().to_path_buf(),
            "fonts/figtree/figtree.woff2".into(),
            Method::GET,
            HeaderMap::new(),
            None,
            opts,
        )
        .await;
        assert_eq!(font_resp.status(), StatusCode::OK);
        assert_eq!(
            font_resp.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(),
            "*"
        );
        let etag = font_resp
            .headers()
            .get(header::ETAG)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();

        let mut inm = HeaderMap::new();
        inm.insert(header::IF_NONE_MATCH, HeaderValue::from_str(&etag).unwrap());
        let not_mod = serve_from_dir(
            dir.path().to_path_buf(),
            "fonts/figtree/figtree.woff2".into(),
            Method::GET,
            inm,
            None,
            opts,
        )
        .await;
        assert_eq!(not_mod.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(
            not_mod.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(),
            "*"
        );

        let css_resp = serve_from_dir(
            dir.path().to_path_buf(),
            "tokens.css".into(),
            Method::GET,
            HeaderMap::new(),
            None,
            opts,
        )
        .await;
        assert_eq!(css_resp.status(), StatusCode::OK);
        assert!(
            css_resp
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none()
        );
    }

    #[tokio::test]
    async fn uploaded_svgs_send_csp_sandbox_on_200_and_304() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join("icon.svg"),
            b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>",
        )
        .unwrap();
        std::fs::write(dir.path().join("photo.webp"), b"RIFF").unwrap();

        let opts = ServeOptions {
            sandbox_svg: true,
            ..ServeOptions::default()
        };
        let svg_resp = serve_from_dir(
            dir.path().to_path_buf(),
            "icon.svg".into(),
            Method::GET,
            HeaderMap::new(),
            None,
            opts,
        )
        .await;
        assert_eq!(svg_resp.status(), StatusCode::OK);
        assert_eq!(
            svg_resp.headers().get(header::CONTENT_SECURITY_POLICY).unwrap(),
            "sandbox"
        );
        assert_eq!(
            svg_resp.headers().get(header::X_CONTENT_TYPE_OPTIONS).unwrap(),
            "nosniff"
        );
        let etag = svg_resp
            .headers()
            .get(header::ETAG)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();

        let mut inm = HeaderMap::new();
        inm.insert(header::IF_NONE_MATCH, HeaderValue::from_str(&etag).unwrap());
        let not_mod = serve_from_dir(
            dir.path().to_path_buf(),
            "icon.svg".into(),
            Method::GET,
            inm,
            None,
            opts,
        )
        .await;
        assert_eq!(not_mod.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(
            not_mod.headers().get(header::CONTENT_SECURITY_POLICY).unwrap(),
            "sandbox"
        );

        let webp_resp = serve_from_dir(
            dir.path().to_path_buf(),
            "photo.webp".into(),
            Method::GET,
            HeaderMap::new(),
            None,
            opts,
        )
        .await;
        assert_eq!(webp_resp.status(), StatusCode::OK);
        assert!(
            webp_resp
                .headers()
                .get(header::CONTENT_SECURITY_POLICY)
                .is_none()
        );
    }
}
