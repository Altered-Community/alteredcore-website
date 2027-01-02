#![allow(dead_code)]

use std::collections::HashMap;
use std::io::Cursor;
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use axum::response::Response;
use http_body_util::BodyExt;
use image::{ImageFormat, Rgba, RgbaImage};
use serde_json::Value;
use tempfile::TempDir;
use tokio::net::TcpListener;
use tower::ServiceExt;

use alteredcore_server::auth::session::{SessionData, SessionStore, unix_now};
use alteredcore_server::build_router;
use alteredcore_server::config::AppConfig;
use alteredcore_server::db::Database;
use alteredcore_server::db::settings::SettingsCache;
use alteredcore_server::policy::features::FeatureRegistry;
use alteredcore_server::state::HostState;

pub const TEST_ENC_KEY: &str =
    "4f3c2a1b0d9e8f70615243342536271809a1b2c3d4e5f60718293a4b5c6d7e8f";

/// A port nothing listens on: tests must not call the public SearchApi, which is the default.
pub const NO_SEARCH_API: &str = "http://127.0.0.1:9";

pub const SITE_ROOT_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

// Valid 1x1 transparent PNG bytes.
pub const TINY_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4,
    0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82,
];

// Runtime-generated test-only RSA PKCS#8 PEM encoded as base64 (never embed static keys).
pub fn test_github_key_b64() -> String {
    use std::sync::LazyLock;
    use base64::Engine;
    use rsa::RsaPrivateKey;
    use rsa::pkcs8::{EncodePrivateKey, LineEnding};

    static KEY_B64: LazyLock<String> = LazyLock::new(|| {
        let mut rng = rand::thread_rng();
        let key = RsaPrivateKey::new(&mut rng, 2048).expect("generate test RSA key");
        let pem = key
            .to_pkcs8_pem(LineEnding::LF)
            .expect("encode test RSA PKCS#8 PEM");
        base64::engine::general_purpose::STANDARD.encode(pem.as_bytes())
    });
    KEY_B64.clone()
}

pub struct TestHarness {
    pub _tmp: TempDir,
    pub state: Arc<HostState>,
    pub app: Router,
    pub session_cookie: String,
    pub csrf_token: String,
}

impl TestHarness {
    pub async fn new(
        env_overrides: HashMap<String, String>,
        settings_map: HashMap<String, String>,
    ) -> Self {
        let (tmp, cfg) = build_harness_config("AlteredCore Admin Test", "dev_", env_overrides);
        let settings = SettingsCache::from_in_memory(settings_map);
        let state = HostState::for_tests(cfg, settings);
        let (session_cookie, csrf_token) = seed_admin_session(&state).await;
        let app = build_router(Arc::clone(&state));

        Self {
            _tmp: tmp,
            state,
            app,
            session_cookie,
            csrf_token,
        }
    }

    pub async fn new_with_db(
        db: Database,
        prefix: &str,
        env_overrides: HashMap<String, String>,
    ) -> Self {
        let (tmp, cfg) = build_harness_config("AlteredCore MySQL Test", prefix, env_overrides);
        let features = FeatureRegistry::load(&cfg.features_manifest_path)
            .unwrap_or_else(|_| FeatureRegistry::embedded_default());
        let state =
            HostState::new(cfg, Some(db), features).expect("build DB-backed HostState");
        let (session_cookie, csrf_token) = seed_admin_session(&state).await;
        let app = build_router(Arc::clone(&state));

        Self {
            _tmp: tmp,
            state,
            app,
            session_cookie,
            csrf_token,
        }
    }

    pub async fn admin_get(&self, uri: &str) -> Response {
        self.app
            .clone()
            .oneshot(
                Request::get(uri)
                    .header(header::COOKIE, &self.session_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
    }

    pub async fn admin_json_req(&self, method: Method, uri: &str, body: Value) -> Response {
        self.app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(uri)
                    .header(header::COOKIE, &self.session_cookie)
                    .header("x-csrf-token", &self.csrf_token)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(serde_json::to_vec(&body).unwrap()))
                    .unwrap(),
            )
            .await
            .unwrap()
    }

    pub async fn admin_delete(&self, uri: &str) -> Response {
        self.app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::DELETE)
                    .uri(uri)
                    .header(header::COOKIE, &self.session_cookie)
                    .header("x-csrf-token", &self.csrf_token)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
    }

    pub async fn admin_multipart(
        &self,
        method: Method,
        uri: &str,
        parts: Vec<MultipartPart>,
    ) -> Response {
        let boundary = "----AlteredCoreTestBoundary7MA4YWxkTrZu0gW";
        let raw = encode_multipart_parts(boundary, parts);
        self.app
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(uri)
                    .header(header::COOKIE, &self.session_cookie)
                    .header("x-csrf-token", &self.csrf_token)
                    .header(
                        header::CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(raw))
                    .unwrap(),
            )
            .await
            .unwrap()
    }
}

fn build_harness_config(
    site_name: &str,
    prefix: &str,
    env_overrides: HashMap<String, String>,
) -> (TempDir, AppConfig) {
    let tmp = TempDir::new().expect("tempdir");
    let site_root = tmp.path().join("site");
    let uploads_dir = site_root.join("uploads");
    let data_dir = site_root.join("data");
    let cache_dir = tmp.path().join("cache");
    let cards_data = site_root.join("features").join("cards").join("data");
    let events_data = site_root.join("features").join("events").join("data");
    std::fs::create_dir_all(&uploads_dir).unwrap();
    std::fs::create_dir_all(&data_dir).unwrap();
    std::fs::create_dir_all(&cache_dir).unwrap();
    std::fs::create_dir_all(&cards_data).unwrap();
    std::fs::create_dir_all(&events_data).unwrap();

    let mut env = HashMap::from([
        ("ENCRYPTION_KEY".into(), TEST_ENC_KEY.into()),
        ("SITE_NAME".into(), site_name.into()),
        ("DB_PREFIX".into(), prefix.into()),
        ("UNIQUES_API_URL".into(), NO_SEARCH_API.into()),
        (
            "AC_SITE_ROOT".into(),
            site_root.to_string_lossy().into_owned(),
        ),
        (
            "UPLOADS_DIR".into(),
            uploads_dir.to_string_lossy().into_owned(),
        ),
        (
            "AC_DATA_DIR".into(),
            data_dir.to_string_lossy().into_owned(),
        ),
        (
            "AC_CACHE_DIR".into(),
            cache_dir.to_string_lossy().into_owned(),
        ),
    ]);
    env.extend(env_overrides);

    let cfg = AppConfig::from_map(&env).expect("valid test config");
    (tmp, cfg)
}

pub fn make_state(
    env_overrides: HashMap<String, String>,
    settings_map: HashMap<String, String>,
) -> Arc<HostState> {
    let mut env = HashMap::from([
        ("ENCRYPTION_KEY".into(), TEST_ENC_KEY.into()),
        ("SITE_NAME".into(), "AlteredCore Test".into()),
        ("DB_PREFIX".into(), "dev_".into()),
        ("UNIQUES_API_URL".into(), NO_SEARCH_API.into()),
    ]);
    env.extend(env_overrides);
    let cfg = AppConfig::from_map(&env).expect("valid test config");
    let settings = SettingsCache::from_in_memory(settings_map);
    HostState::for_tests(cfg, settings)
}

pub fn make_public_state(
    env_overrides: HashMap<String, String>,
    settings_map: HashMap<String, String>,
) -> Arc<HostState> {
    let mut env = HashMap::from([
        ("ENCRYPTION_KEY".into(), TEST_ENC_KEY.into()),
        ("SITE_NAME".into(), "AlteredCore Test".into()),
        ("DB_PREFIX".into(), "dev_".into()),
        ("UNIQUES_API_URL".into(), NO_SEARCH_API.into()),
        ("AC_SITE_ROOT".into(), SITE_ROOT_DIR.into()),
    ]);
    env.extend(env_overrides);
    let cfg = AppConfig::from_map(&env).expect("valid test config");
    let settings = SettingsCache::from_in_memory(settings_map);
    HostState::for_tests(cfg, settings)
}

pub struct MultipartPart {
    pub name: String,
    pub filename: Option<String>,
    pub content_type: Option<String>,
    pub data: Vec<u8>,
}

impl MultipartPart {
    pub fn text(name: &str, value: &str) -> Self {
        Self {
            name: name.into(),
            filename: None,
            content_type: None,
            data: value.as_bytes().to_vec(),
        }
    }

    pub fn file(name: &str, filename: &str, content_type: &str, data: Vec<u8>) -> Self {
        Self {
            name: name.into(),
            filename: Some(filename.into()),
            content_type: Some(content_type.into()),
            data,
        }
    }
}

pub fn encode_multipart_parts(boundary: &str, parts: Vec<MultipartPart>) -> Vec<u8> {
    let mut raw = Vec::new();
    for part in parts {
        raw.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        match part.filename {
            Some(fname) => {
                raw.extend_from_slice(
                    format!(
                        "Content-Disposition: form-data; name=\"{}\"; filename=\"{}\"\r\n",
                        part.name, fname
                    )
                    .as_bytes(),
                );
                if let Some(ct) = part.content_type {
                    raw.extend_from_slice(format!("Content-Type: {ct}\r\n").as_bytes());
                }
                raw.extend_from_slice(b"\r\n");
            }
            None => {
                raw.extend_from_slice(
                    format!(
                        "Content-Disposition: form-data; name=\"{}\"\r\n\r\n",
                        part.name
                    )
                    .as_bytes(),
                );
            }
        }
        raw.extend_from_slice(&part.data);
        raw.extend_from_slice(b"\r\n");
    }
    raw.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
    raw
}

pub fn build_multipart_body(
    boundary: &str,
    fields: &[(&str, &str)],
    files: &[(&str, &str, &str, &[u8])],
) -> Vec<u8> {
    let mut parts = Vec::with_capacity(fields.len() + files.len());
    for (name, val) in fields {
        parts.push(MultipartPart::text(name, val));
    }
    for (field, filename, ct, bytes) in files {
        parts.push(MultipartPart::file(field, filename, ct, bytes.to_vec()));
    }
    encode_multipart_parts(boundary, parts)
}

pub async fn body_bytes(resp: Response) -> Vec<u8> {
    resp.into_body().collect().await.unwrap().to_bytes().to_vec()
}

pub async fn body_string(resp: Response) -> String {
    let bytes = body_bytes(resp).await;
    String::from_utf8_lossy(&bytes).into_owned()
}

pub async fn read_json(resp: Response) -> Value {
    let bytes = body_bytes(resp).await;
    serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        panic!(
            "expected JSON body, got error {e}: {}",
            String::from_utf8_lossy(&bytes)
        )
    })
}

pub async fn body_json(resp: Response) -> Value {
    read_json(resp).await
}

pub fn extract_set_cookie(resp: &Response, name: &str) -> Option<String> {
    let prefix = format!("{name}=");
    for val in resp.headers().get_all(header::SET_COOKIE) {
        if let Ok(s) = val.to_str()
            && let Some(rest) = s.strip_prefix(&prefix)
        {
            return Some(rest.split(';').next().unwrap_or("").to_string());
        }
    }
    None
}

pub fn assert_admin_security_headers(resp: &Response) {
    assert_eq!(
        resp.headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("private, no-store"),
        "admin responses must set Cache-Control: private, no-store"
    );
    assert_eq!(
        resp.headers()
            .get(header::X_CONTENT_TYPE_OPTIONS)
            .and_then(|v| v.to_str().ok()),
        Some("nosniff"),
        "admin responses must set X-Content-Type-Options: nosniff"
    );
}

pub async fn seed_admin_session(state: &HostState) -> (String, String) {
    let token = SessionStore::generate_token();
    let mut sdata = SessionData {
        admin_logged_in: true,
        admin_logged_in_at: unix_now(),
        admin_username: Some("superadmin".into()),
        user_id: Some(1),
        ..Default::default()
    };
    let csrf = sdata.ensure_csrf_token();
    state
        .sessions
        .save(&token, &sdata, unix_now() + 3600)
        .await
        .expect("save admin session");
    let cookie = format!("{}={token}", state.config.session_cookie_name());
    (cookie, csrf)
}

pub async fn seed_session(state: &HostState, data: SessionData) -> (String, String) {
    let tok = SessionStore::generate_token();
    let csrf = data.csrf_token.clone().unwrap_or_else(|| "a".repeat(64));
    let mut saved = data;
    saved.csrf_token = Some(csrf.clone());
    state
        .sessions
        .save(&tok, &saved, unix_now() + 3600)
        .await
        .unwrap();
    let cookie = format!("{}={tok}", state.config.session_cookie_name());
    (cookie, csrf)
}

pub fn kc_user_session(uid: i64, sub: &str, email: &str) -> SessionData {
    let cipher = alteredcore_server::auth::cipher::AuthTokenCipher::new(TEST_ENC_KEY);
    let mut session = SessionData {
        user_id: Some(uid),
        kc_logged_in: true,
        kc_logged_in_at: unix_now(),
        kc_sub: Some(sub.to_string()),
        kc_username: Some("alice".to_string()),
        kc_email: Some(email.to_string()),
        kc_access_token_exp: unix_now() + 3600,
        lang: Some("en".to_string()),
        ..SessionData::default()
    };
    session.set_kc_access_token(&cipher, Some("mock-kc-access-token"));
    session
}

/// The settings that turn Keycloak on, for the sessions of [`kc_user_session`] and [`card_admin_session`].
pub fn keycloak_env() -> [(String, String); 3] {
    [
        ("KC_URL".into(), "https://auth.example.test".into()),
        ("KC_REALM".into(), "players".into()),
        ("KC_CLIENT_ID".into(), "main-site".into()),
    ]
}

/// An (unsigned) Keycloak access token with these realm roles.
pub fn access_token_with_roles(roles: &[&str]) -> String {
    use base64::Engine as _;
    let claims = serde_json::json!({ "sub": "sub-1", "realm_access": { "roles": roles } });
    let payload =
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(claims.to_string());
    format!("h.{payload}.s")
}

/// A signed-in Keycloak user without any site group, whose rights on the cards are these realm roles.
pub fn card_admin_session(roles: &[&str]) -> SessionData {
    let cipher = alteredcore_server::auth::cipher::AuthTokenCipher::new(TEST_ENC_KEY);
    let mut session = kc_user_session(1, "sub-1", "alice@example.test");
    session.set_kc_access_token(&cipher, Some(&access_token_with_roles(roles)));
    session
}

pub fn super_admin_session() -> SessionData {
    SessionData {
        admin_logged_in: true,
        admin_logged_in_at: unix_now(),
        admin_username: Some("superadmin".to_string()),
        lang: Some("en".to_string()),
        ..SessionData::default()
    }
}

pub fn make_test_png(width: u32, height: u32) -> Vec<u8> {
    let mut img = RgbaImage::new(width, height);
    for (x, y, px) in img.enumerate_pixels_mut() {
        *px = Rgba([(x * 13) as u8, (y * 17) as u8, 180, 255]);
    }
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, ImageFormat::Png).unwrap();
    out.into_inner()
}

pub async fn spawn_mock_server(router: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    format!("http://{addr}")
}

pub async fn send_oneshot(app: &Router, req: Request<Body>) -> Response {
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_ne!(resp.status(), StatusCode::IM_A_TEAPOT);
    resp
}
