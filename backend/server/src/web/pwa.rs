use std::path::Path;
use std::sync::Arc;
use std::time::UNIX_EPOCH;

use axum::extract::{Query, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use md5::{Digest, Md5};
use serde::Deserialize;
use serde_json::json;

use crate::state::HostState;
use crate::web::spa::{ds_url, html_escape, safe_json_for_script};

pub const OFFLINE_STYLESHEETS: &[&str] = &[
    "tokens/tokens.css",
    "css/base.css",
    "css/components/button.css",
    "css/components/card.css",
];

const SITE_DESCRIPTION_EN: &str = "Unofficial community website";
const SITE_DESCRIPTION_FR: &str = "Site communautaire non officiel";

pub(crate) fn compute_sw_version(static_dir: &Path) -> String {
    let mut files = vec![
        static_dir.join("assets/favicon/web-app-manifest-192x192.png"),
        static_dir.join("frontend/dist/app-manifest.json"),
    ];
    for rel in OFFLINE_STYLESHEETS {
        files.push(static_dir.join("design-system").join(rel));
    }
    let mut acc = String::from("rust-sw-v1:");
    for path in files {
        match std::fs::read(&path) {
            Ok(bytes) => {
                let mtime = std::fs::metadata(&path)
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_secs())
                    .unwrap_or(0);
                let digest = hex::encode(Md5::digest(&bytes));
                acc.push_str(&format!("{mtime}:{digest}"));
            }
            Err(_) => acc.push('-'),
        }
    }
    let final_digest = hex::encode(Md5::digest(acc.as_bytes()));
    final_digest[..12].to_string()
}

/// `GET /sw.js` and `GET /sw.php` — exact port of `sw.php`.
pub async fn service_worker(State(state): State<Arc<HostState>>) -> Response {
    let base = &state.config.base_url;
    let version = state.cached_sw_version();
    let mut precache = vec![
        format!("{base}/offline"),
        format!("{base}/assets/favicon/web-app-manifest-192x192.png"),
    ];
    for rel in OFFLINE_STYLESHEETS {
        precache.push(ds_url(&state.config.static_dir, base, rel));
    }

    let sw_config = json!({
        "version": version,
        "base": base,
        "offline": format!("{base}/offline"),
        "precache": precache,
    });
    let config_json = serde_json::to_string(&sw_config).unwrap_or_else(|_| "{}".into());

    let body = format!(
        r#"'use strict';

const CONFIG = {config_json};

const PRECACHE  = 'ac-precache-' + CONFIG.version;
const RUNTIME   = 'ac-runtime-' + CONFIG.version;
const IMMUTABLE = 'ac-immutable-' + CONFIG.version;
const CDN       = 'ac-cdn-v1';
const KEEP      = [PRECACHE, RUNTIME, IMMUTABLE, CDN];
const RUNTIME_MAX_ENTRIES = 200;
const CDN_MAX_ENTRIES     = 60;

const BYPASS_RE = /^\/(?:auth|admin|api|papi)(?:\/|$)/i;
const ANGULAR_HASHED_RE = /^\/frontend\/dist\/browser\/.+-[A-Za-z0-9_-]{{8,}}\.(?:css|js|mjs|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf)$/i;
const STATIC_DIR_RE = /^\/(?:css|js|assets|design-system|(?:features|frontend)\/[a-z0-9_-]+)\//;
const STATIC_EXT_RE = /\.(?:css|js|mjs|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf)$/i;
const CODE_EXT_RE   = /\.(?:css|js|mjs)$/i;
const CDN_PINNED_RE = new RegExp(
    '^https://cdn\\.jsdelivr\\.net/(?:npm/(?:@[^/]+/)?[^/@]+|gh/[^/]+/[^/@]+)@v?\\d+\\.\\d+\\.\\d+[^/]*/' +
    '|^https://cdnjs\\.cloudflare\\.com/ajax/libs/[^/]+/\\d+\\.\\d+\\.\\d+[^/]*/'
);

self.addEventListener('install', (event) => {{
    event.waitUntil(
        caches.open(PRECACHE)
            .then((cache) => cache.addAll(CONFIG.precache.map((url) => new Request(url, {{ cache: 'reload' }}))))
            .then(() => self.skipWaiting())
    );
}});

self.addEventListener('activate', (event) => {{
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key.indexOf('ac-') === 0 && KEEP.indexOf(key) === -1)
                    .map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
}});

self.addEventListener('fetch', (event) => {{
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    if (url.origin !== self.location.origin) {{
        if (CDN_PINNED_RE.test(req.url)) event.respondWith(cacheFirst(event));
        return;
    }}

    if (url.pathname !== CONFIG.base && url.pathname.indexOf(CONFIG.base + '/') !== 0) return;
    const path = url.pathname === CONFIG.base ? '/' : url.pathname.slice(CONFIG.base.length);
    if (BYPASS_RE.test(path)) return;

    if (req.mode === 'navigate') {{
        event.respondWith(networkOrOffline(req));
        return;
    }}

    if (path === '/assets/favicon/manifest.php' || path === '/manifest.webmanifest') {{
        event.respondWith(networkFirst(event));
        return;
    }}

    if (ANGULAR_HASHED_RE.test(path)) {{
        event.respondWith(cacheFirstImmutable(event));
        return;
    }}

    if (STATIC_DIR_RE.test(path) && STATIC_EXT_RE.test(path)) {{
        const versioned = url.searchParams.has('v');
        if (!versioned && CODE_EXT_RE.test(path)) {{
            event.respondWith(networkFirst(event));
        }} else {{
            event.respondWith(staleWhileRevalidate(event));
        }}
    }}
}});

function isCacheableResponse(res, requireBasic) {{
    if (!res || !res.ok || res.status < 200 || res.status >= 300 || res.status === 206) {{
        return false;
    }}
    if (requireBasic && res.type !== 'basic') {{
        return false;
    }}
    const cc = (res.headers.get('Cache-Control') || '').toLowerCase();
    if (cc.indexOf('no-store') !== -1 || cc.indexOf('private') !== -1) {{
        return false;
    }}
    return true;
}}

async function networkOrOffline(req) {{
    try {{
        return await fetch(req);
    }} catch (err) {{
        const cache = await caches.open(PRECACHE);
        const offline = await cache.match(CONFIG.offline);
        return offline || Response.error();
    }}
}}

async function cacheFirstImmutable(event) {{
    const req = event.request;
    const cache = await caches.open(IMMUTABLE);
    const cached = await cache.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (isCacheableResponse(res, true)) {{
        await cache.put(req, res.clone());
    }}
    return res;
}}

async function networkFirst(event) {{
    const req = event.request;
    const cache = await caches.open(RUNTIME);
    try {{
        const res = await fetch(req);
        if (isCacheableResponse(res, true)) {{
            await cache.put(req, res.clone());
            event.waitUntil(trimCache(RUNTIME, RUNTIME_MAX_ENTRIES));
        }}
        return res;
    }} catch (err) {{
        const cached = await cache.match(req);
        if (cached) return cached;
        throw err;
    }}
}}

async function staleWhileRevalidate(event) {{
    const req = event.request;
    const precache = await caches.open(PRECACHE);
    const precached = await precache.match(req);
    const cache = await caches.open(RUNTIME);
    const cached = precached || await cache.match(req);
    const update = fetch(req).then(async (res) => {{
        if (isCacheableResponse(res, true)) {{
            await cache.put(req, res.clone());
            await trimCache(RUNTIME, RUNTIME_MAX_ENTRIES);
        }}
        return res;
    }});
    if (cached) {{
        event.waitUntil(update.catch(() => {{}}));
        return cached;
    }}
    return update;
}}

async function cacheFirst(event) {{
    const req = event.request;
    const cache = await caches.open(CDN);
    const cached = await cache.match(req.url);
    if (cached) return cached;
    let res;
    try {{
        res = await fetch(req.url, {{ mode: 'cors', credentials: 'omit' }});
    }} catch (err) {{
        return fetch(req);
    }}
    if (isCacheableResponse(res, false)) {{
        await cache.put(req.url, res.clone());
        event.waitUntil(trimCache(CDN, CDN_MAX_ENTRIES));
    }}
    return res;
}}

async function trimCache(name, max) {{
    const cache = await caches.open(name);
    const keys = await cache.keys();
    for (let i = 0; i < keys.length - max; i++) {{
        await cache.delete(keys[i]);
    }}
}}
"#
    );

    let mut resp = (StatusCode::OK, body).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/javascript; charset=utf-8"),
    );
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    resp
}

/// `GET /offline` and `GET /offline.php` — static precached offline page (no session cookies).
pub async fn offline_page(State(state): State<Arc<HostState>>) -> Response {
    let base = &state.config.base_url;
    let site_name = state
        .settings
        .get("site_name", &state.config.site_name)
        .await;
    let site_name = if site_name.is_empty() {
        state.config.site_name.clone()
    } else {
        site_name
    };

    let txt = json!({
        "en": {
            "title": "You are offline",
            "text": "This page could not be loaded because there is no network connection. Check your connection and try again.",
            "retry": "Try again",
        },
        "fr": {
            "title": "Vous êtes hors ligne",
            "text": "Cette page n'a pas pu être chargée faute de connexion réseau. Vérifiez votre connexion puis réessayez.",
            "retry": "Réessayer",
        }
    });

    let css_links: String = OFFLINE_STYLESHEETS
        .iter()
        .map(|rel| {
            let href = ds_url(&state.config.static_dir, base, rel);
            format!(r#"    <link rel="stylesheet" href="{}">"#, html_escape(&href))
        })
        .collect::<Vec<_>>()
        .join("\n");

    let html = format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta name="robots" content="noindex">
    <title>You are offline — {esc_site}</title>
    <link rel="icon" type="image/png" sizes="192x192" href="{esc_base}/assets/favicon/web-app-manifest-192x192.png">
    <script>(function(){{try{{if(localStorage.getItem('acTheme')==='dark')document.documentElement.setAttribute('data-theme','dark');}}catch(e){{}}}}());</script>
{css_links}
    <style>
        body {{ margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
               padding: max(1.5rem, env(safe-area-inset-top)) max(1.5rem, env(safe-area-inset-right))
                        max(1.5rem, env(safe-area-inset-bottom)) max(1.5rem, env(safe-area-inset-left));
               box-sizing: border-box; }}
        .offline-card {{ max-width: 420px; width: 100%; padding: var(--ac-space-8) var(--ac-space-6); text-align: center; }}
        .offline-card img {{ width: 96px; height: 96px; margin-bottom: var(--ac-space-4); }}
        .offline-card h1 {{ font: var(--ac-font-title); margin: 0 0 var(--ac-space-3); color: var(--ac-color-text); }}
        .offline-card p {{ font: var(--ac-font-body); line-height: 1.55; margin: 0 0 var(--ac-space-6); color: var(--ac-color-text-2); }}
    </style>
</head>
<body>
    <main class="offline-card ac-card">
        <img src="{esc_base}/assets/favicon/web-app-manifest-192x192.png" alt="{esc_site}">
        <h1 id="offline-title">You are offline</h1>
        <p id="offline-text">This page could not be loaded because there is no network connection. Check your connection and try again.</p>
        <button type="button" id="offline-retry" class="ac-button">Try again</button>
    </main>
    <script>
    (function () {{
        var txt = {json_txt};
        var siteName = {json_site};
        var lang = null;
        try {{ lang = localStorage.getItem('acUiLang'); }} catch (e) {{}}
        if (!txt[lang]) lang = (navigator.language || '').toLowerCase().indexOf('fr') === 0 ? 'fr' : 'en';
        var t = txt[lang];
        document.documentElement.lang = lang;
        document.title = t.title + ' — ' + siteName;
        document.getElementById('offline-title').textContent = t.title;
        document.getElementById('offline-text').textContent = t.text;
        var btn = document.getElementById('offline-retry');
        btn.textContent = t.retry;
        btn.addEventListener('click', function () {{ location.reload(); }});
        window.addEventListener('online', function () {{ location.reload(); }});
    }}());
    </script>
</body>
</html>"#,
        esc_site = html_escape(&site_name),
        esc_base = html_escape(base),
        css_links = css_links,
        json_txt = safe_json_for_script(&txt),
        json_site = safe_json_for_script(&json!(site_name)),
    );

    let mut resp = (StatusCode::OK, html).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    resp.headers_mut().insert(
        header::HeaderName::from_static("x-robots-tag"),
        HeaderValue::from_static("noindex"),
    );
    resp
}

#[derive(Debug, Deserialize)]
pub struct ManifestQuery {
    pub lang: Option<String>,
}

/// `GET /assets/favicon/manifest.php` and `GET /manifest.webmanifest`.
pub async fn web_manifest(
    State(state): State<Arc<HostState>>,
    Query(query): Query<ManifestQuery>,
) -> Response {
    let lang = if query.lang.as_deref() == Some("fr") {
        "fr"
    } else {
        "en"
    };
    let settings = state.settings.all().await;
    let site_name = settings
        .get("site_name")
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());
    let description = settings
        .get(&format!("meta_description_{lang}"))
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| {
            if lang == "fr" {
                SITE_DESCRIPTION_FR.to_string()
            } else {
                SITE_DESCRIPTION_EN.to_string()
            }
        });

    let theme_color = state
        .cached_ds_token("--ac-header-bg", "light")
        .unwrap_or_else(|| "#1a6fd9".to_string());
    let bg_color = state
        .cached_ds_token("--ac-color-bg-app", "light")
        .unwrap_or_else(|| "#f0f6ff".to_string());
    let base = &state.config.base_url;
    let icon_dir = format!("{base}/assets/favicon");
    let (news_label, account_label) = if lang == "fr" {
        ("Actualités", "Mon compte")
    } else {
        ("News", "My account")
    };

    let manifest = json!({
        "id": format!("{base}/"),
        "name": site_name,
        "short_name": site_name,
        "description": description,
        "lang": lang,
        "dir": "ltr",
        "start_url": format!("{base}/"),
        "scope": format!("{base}/"),
        "display": "standalone",
        "theme_color": theme_color,
        "background_color": bg_color,
        "icons": [
            { "src": format!("{icon_dir}/web-app-manifest-192x192.png"), "sizes": "192x192", "type": "image/png", "purpose": "any" },
            { "src": format!("{icon_dir}/web-app-manifest-512x512.png"), "sizes": "512x512", "type": "image/png", "purpose": "any" },
            { "src": format!("{icon_dir}/web-app-manifest-maskable-192x192.png"), "sizes": "192x192", "type": "image/png", "purpose": "maskable" },
            { "src": format!("{icon_dir}/web-app-manifest-maskable-512x512.png"), "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
        ],
        "shortcuts": [
            {
                "name": news_label,
                "url": format!("{base}/pages/news"),
                "icons": [{ "src": format!("{icon_dir}/web-app-manifest-192x192.png"), "sizes": "192x192", "type": "image/png" }]
            },
            {
                "name": account_label,
                "url": format!("{base}/pages/account"),
                "icons": [{ "src": format!("{icon_dir}/web-app-manifest-192x192.png"), "sizes": "192x192", "type": "image/png" }]
            }
        ]
    });

    let body = serde_json::to_string_pretty(&manifest).unwrap_or_else(|_| "{}".into());
    let mut resp = (StatusCode::OK, body).into_response();
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/manifest+json"),
    );
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=3600"),
    );
    resp
}
