mod common;

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use axum::Router;
use axum::body::Body;
use axum::extract::Query;
use axum::http::{HeaderMap, Request, StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use serde_json::{Value, json};
use tower::ServiceExt;

use alteredcore_server::auth::session::SessionData;
use alteredcore_server::build_router;
use common::{
    body_json, kc_user_session, make_public_state, seed_session, spawn_mock_server,
    test_github_key_b64,
};

#[tokio::test]
async fn site_home_page_and_news_endpoints() {
    let settings = HashMap::from([
        (
            "homepage_content_en".into(),
            "<p>Check <a href=\"/pages/decks\">Deck Hub</a> and <a href=\"/pages/cards\">Card DB</a>.</p>"
                .into(),
        ),
        (
            "privacy_content_en".into(),
            "<p>We respect your privacy.</p>".into(),
        ),
        ("features_disabled".into(), r#"["rebuilder"]"#.into()),
    ]);
    let state = make_public_state(
        HashMap::from([("SHOW_NEWSLETTER".into(), "1".into())]),
        settings,
    );
    let app = build_router(Arc::clone(&state));

    // /api/v1/site/home strips link to disabled feature (/pages/decks) while preserving active (/pages/cards)
    let resp = app
        .clone()
        .oneshot(Request::get("/api/v1/site/home").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let home = body_json(resp).await;
    assert_eq!(home["showNewsletter"], true);
    assert_eq!(home["perRow"], 3);
    assert_eq!(home["shop"]["url"], "https://shop.altered.re");
    let html = home["contentHtml"].as_str().unwrap();
    assert!(
        !html.contains("/pages/decks"),
        "disabled feature link must be unwrapped: {html}"
    );
    assert!(html.contains("Deck Hub"), "anchor prose must stay intact");
    assert!(html.contains("/pages/cards"), "active feature link must remain");

    // /api/v1/site/page?slug=privacy returns built-in privacy policy HTML
    let priv_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/page?slug=privacy")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(priv_resp.status(), StatusCode::OK);
    let priv_json = body_json(priv_resp).await;
    assert_eq!(priv_json["slug"], "privacy");
    assert_eq!(priv_json["type"], "privacy");
    assert!(
        priv_json["contentHtml"]
            .as_str()
            .unwrap_or("")
            .contains("respect your privacy")
    );

    // Unknown page slug -> 404
    let miss_page = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/page?slug=does-not-exist")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(miss_page.status(), StatusCode::NOT_FOUND);

    // /api/v1/site/news returns valid pagination payload
    let news_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/news?page=1&limit=9")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(news_resp.status(), StatusCode::OK);
    let news_json = body_json(news_resp).await;
    assert_eq!(news_json["page"], 1);
    assert!(news_json["items"].is_array());
    assert!(news_json["categories"].is_array());

    // /api/v1/site/news-detail unknown slug -> 404
    let detail_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/news-detail?slug=unknown-article")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(detail_resp.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn site_projects_validation_and_honeypot() {
    let state = make_public_state(HashMap::new(), HashMap::new());
    let (cookie, csrf) = seed_session(&state, SessionData::default()).await;
    let app = build_router(Arc::clone(&state));

    let get_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/projects")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(get_resp.status(), StatusCode::OK);
    let get_json = body_json(get_resp).await;
    assert!(get_json["projects"].is_array());

    // Missing CSRF -> 403
    let no_csrf = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/projects")
                .header(header::COOKIE, &cookie)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"title":"Test"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(no_csrf.status(), StatusCode::FORBIDDEN);

    // Validation error -> 422
    let invalid = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/projects")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"title":"","url":"javascript:alert(1)","contact":""}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(invalid.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let inv_json = body_json(invalid).await;
    assert_eq!(inv_json["ok"], false);
    assert!(!inv_json["errors"].as_array().unwrap().is_empty());

    // Honeypot triggered -> silent 200 ok
    let hp = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/projects")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"_hp":"bot-value","title":"Spam"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(hp.status(), StatusCode::OK);
    assert_eq!(body_json(hp).await["ok"], true);
}

#[tokio::test]
async fn site_newsletter_listmonk_and_double_opt_in_anti_enumeration() {
    let mock_lm = Router::new()
        .route(
            "/api/subscribers",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let query = q.get("query").map(String::as_str).unwrap_or("");
                if query.contains("existing@example.com") {
                    axum::Json(json!({
                        "data": {
                            "results": [{
                                "id": 7,
                                "email": "existing@example.com",
                                "status": "enabled",
                                "lists": [{ "id": 10, "subscription_status": "confirmed" }]
                            }]
                        }
                    }))
                    .into_response()
                } else if query.contains("blocked@example.com") {
                    axum::Json(json!({
                        "data": {
                            "results": [{
                                "id": 8,
                                "email": "blocked@example.com",
                                "status": "blocklisted",
                                "lists": []
                            }]
                        }
                    }))
                    .into_response()
                } else {
                    axum::Json(json!({ "data": { "results": [] } })).into_response()
                }
            })
            .post(|| async {
                (
                    StatusCode::OK,
                    axum::Json(json!({ "data": { "id": 42, "status": "enabled" } })),
                )
            }),
        )
        .route(
            "/api/subscribers/{id}",
            axum::routing::put(|| async { axum::Json(json!({ "data": { "ok": true } })) }),
        );
    let lm_url = spawn_mock_server(mock_lm).await;

    // 1. Disabled -> 404
    let disabled_state = make_public_state(
        HashMap::from([("SHOW_NEWSLETTER".into(), "0".into())]),
        HashMap::new(),
    );
    let (dc, dcsrf) = seed_session(&disabled_state, SessionData::default()).await;
    let disabled_resp = build_router(disabled_state)
        .oneshot(
            Request::post("/api/v1/site/newsletter")
                .header(header::COOKIE, &dc)
                .header("x-csrf-token", &dcsrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"email":"new@example.com"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(disabled_resp.status(), StatusCode::NOT_FOUND);

    // 2. Double opt-in mode: anti-enumeration normalizes already & blocklisted -> pending
    let state = make_public_state(
        HashMap::from([
            ("SHOW_NEWSLETTER".into(), "1".into()),
            ("LISTMONK_URL".into(), lm_url),
            ("LISTMONK_API_USER".into(), "apiuser".into()),
            ("LISTMONK_API_TOKEN".into(), "apitoken".into()),
            ("LISTMONK_LIST_EN".into(), "10".into()),
            ("LISTMONK_LIST_FR".into(), "11".into()),
            ("LISTMONK_DOUBLE_OPT_IN".into(), "1".into()),
        ]),
        HashMap::new(),
    );
    let app = build_router(Arc::clone(&state));

    // Invalid email -> 422
    let (c0, csrf0) = seed_session(&state, SessionData::default()).await;
    let bad = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/newsletter")
                .header(header::COOKIE, &c0)
                .header("x-csrf-token", &csrf0)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"email":"not-an-email"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // Already-subscribed email under double opt-in -> normalized to "pending" (WPC-009)
    let (c1, csrf1) = seed_session(&state, SessionData::default()).await;
    let already = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/newsletter")
                .header(header::COOKIE, &c1)
                .header("x-csrf-token", &csrf1)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"email":"existing@example.com","lang":"en"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(already.status(), StatusCode::OK);
    let already_json = body_json(already).await;
    assert_eq!(already_json["ok"], true);
    assert_eq!(already_json["status"], "pending");

    // Immediate second submission in same session -> 429 cooldown + Retry-After
    let throttled = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/newsletter")
                .header(header::COOKIE, &c1)
                .header("x-csrf-token", &csrf1)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"email":"another@example.com"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(throttled.status(), StatusCode::TOO_MANY_REQUESTS);
    assert!(throttled.headers().get(header::RETRY_AFTER).is_some());

    // Blocklisted email in fresh session -> also normalized to "pending"
    let (c2, csrf2) = seed_session(&state, SessionData::default()).await;
    let blocked = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/newsletter")
                .header(header::COOKIE, &c2)
                .header("x-csrf-token", &csrf2)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"email":"blocked@example.com","lang":"en"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(blocked.status(), StatusCode::OK);
    assert_eq!(body_json(blocked).await["status"], "pending");
}

#[tokio::test]
async fn site_feedback_validation_and_github_app_base64_key_e2e() {
    let token_hits = Arc::new(AtomicUsize::new(0));
    let issue_hits = Arc::new(AtomicUsize::new(0));
    let th = Arc::clone(&token_hits);
    let ih = Arc::clone(&issue_hits);

    let mock_gh = Router::new()
        .route(
            "/app/installations/999/access_tokens",
            post(move |headers: HeaderMap| {
                let th = Arc::clone(&th);
                async move {
                    let auth = headers
                        .get(header::AUTHORIZATION)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");
                    assert!(auth.starts_with("Bearer "), "missing JWT bearer");
                    let jwt = auth.trim_start_matches("Bearer ");
                    assert_eq!(jwt.split('.').count(), 3, "must be 3-part RS256 JWT");
                    th.fetch_add(1, Ordering::SeqCst);
                    (
                        StatusCode::CREATED,
                        axum::Json(json!({ "token": "ghs_mock_installation_token" })),
                    )
                }
            }),
        )
        .route(
            "/repos/Altered-Community/community-feedback/issues",
            post(move |headers: HeaderMap, axum::Json(body): axum::Json<Value>| {
                let ih = Arc::clone(&ih);
                async move {
                    assert_eq!(
                        headers.get(header::AUTHORIZATION).unwrap(),
                        "Bearer ghs_mock_installation_token"
                    );
                    assert_eq!(body["title"], "[Bug] Card search filter broken");
                    let labels = body["labels"].as_array().unwrap();
                    assert!(labels.iter().any(|l| l == "bug"));
                    assert!(labels.iter().any(|l| l == "card-search"));
                    ih.fetch_add(1, Ordering::SeqCst);
                    (
                        StatusCode::CREATED,
                        axum::Json(json!({
                            "id": 123,
                            "number": 45,
                            "html_url": "https://github.com/Altered-Community/community-feedback/issues/45"
                        })),
                    )
                }
            }),
        );
    let gh_url = spawn_mock_server(mock_gh).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("GITHUB_APP_ID".into(), "12345".into()),
            ("GITHUB_APP_INSTALLATION_ID".into(), "999".into()),
            ("GITHUB_APP_PRIVATE_KEY".into(), test_github_key_b64()),
            (
                "GITHUB_REPO".into(),
                "Altered-Community/community-feedback".into(),
            ),
            ("GITHUB_API_BASE_URL".into(), gh_url),
        ]),
        // Disable rebuilder so "deckbuilder" feedback service is filtered out
        HashMap::from([("features_disabled".into(), r#"["rebuilder"]"#.into())]),
    );
    let app = build_router(Arc::clone(&state));

    // Unauthenticated -> 401
    let unauth = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/feedback")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

    let (cookie, csrf) = seed_session(
        &state,
        kc_user_session(10, "sub-alice-1", "alice@example.com"),
    )
    .await;

    // Authenticated GET returns active services (card-search present, deckbuilder excluded)
    let get_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/feedback")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(get_resp.status(), StatusCode::OK);
    let meta = body_json(get_resp).await;
    assert_eq!(meta["isRateLimited"], false);
    assert_eq!(meta["githubRepo"], "Altered-Community/community-feedback");
    let svcs: Vec<&str> = meta["services"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    assert!(svcs.contains(&"general"));
    assert!(svcs.contains(&"card-search"));
    assert!(!svcs.contains(&"deckbuilder"));
    assert!(svcs.contains(&"other"));

    // Validation error -> 422
    let invalid = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/feedback")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"type":"bug","service":"card-search","title":"hi","description":"short"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(invalid.status(), StatusCode::UNPROCESSABLE_ENTITY);

    // Valid POST -> RS256 JWT + installation token + issue creation -> 201
    let created = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/feedback")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"type":"bug","service":"card-search","title":"Card search filter broken","description":"When I select Axiom and cost 2, the reset button stays disabled.","link":"https://altered.re/pages/cards"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(created.status(), StatusCode::CREATED);
    let created_json = body_json(created).await;
    assert_eq!(created_json["ok"], true);
    assert_eq!(
        created_json["issueUrl"],
        "https://github.com/Altered-Community/community-feedback/issues/45"
    );
    assert_eq!(token_hits.load(Ordering::SeqCst), 1);
    assert_eq!(issue_hits.load(Ordering::SeqCst), 1);

    // Immediate second submission -> 429 rate-limited
    let again = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/feedback")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"type":"bug","service":"card-search","title":"Another valid title here","description":"Another detailed description exceeding ten chars."}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(again.status(), StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn site_account_preferences_newsletter_and_delete() {
    let mock_lm = Router::new()
        .route(
            "/api/subscribers",
            get(|| async {
                axum::Json(json!({
                    "data": {
                        "results": [{
                            "id": 99,
                            "email": "alice@example.com",
                            "status": "enabled",
                            "lists": [{ "id": 10, "subscription_status": "confirmed" }]
                        }]
                    }
                }))
            })
            .post(|| async { axum::Json(json!({ "data": { "id": 99 } })) }),
        )
        .route(
            "/api/subscribers/{id}",
            axum::routing::put(|| async { axum::Json(json!({ "data": { "ok": true } })) }),
        );
    let lm_url = spawn_mock_server(mock_lm).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("SHOW_NEWSLETTER".into(), "1".into()),
            ("LISTMONK_URL".into(), lm_url),
            ("LISTMONK_API_USER".into(), "u".into()),
            ("LISTMONK_API_TOKEN".into(), "t".into()),
            ("LISTMONK_LIST_EN".into(), "10".into()),
            ("LISTMONK_LIST_FR".into(), "11".into()),
        ]),
        HashMap::new(),
    );
    let (cookie, csrf) = seed_session(
        &state,
        kc_user_session(10, "sub-alice-2", "alice@example.com"),
    )
    .await;
    let app = build_router(Arc::clone(&state));

    // GET profile + masked email + Listmonk status
    let profile_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/account")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(profile_resp.status(), StatusCode::OK);
    let profile = body_json(profile_resp).await;
    assert_eq!(profile["newsletter"]["enabled"], true);
    assert_eq!(profile["newsletter"]["subscribed"], true);
    let masked = profile["emailMasked"].as_str().unwrap_or("");
    assert!(
        !masked.is_empty() && !masked.contains("alice@"),
        "email must be masked: {masked}"
    );

    // POST save_preferences switches session language to fr
    let pref_resp = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/account")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"save_preferences","lang_pref":"fr"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(pref_resp.status(), StatusCode::OK);
    assert_eq!(body_json(pref_resp).await["lang"], "fr");

    // POST delete_account destroys session
    let del_resp = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/account")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(
                    r#"{"action":"delete_account","confirm":"DELETE"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(del_resp.status(), StatusCode::OK);
    assert_eq!(body_json(del_resp).await["deleted"], true);

    // Subsequent GET with old cookie -> 401
    let after = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/account")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(after.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn site_account_save_auto_lang_pref_clears_session_lang() {
    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
        ]),
        HashMap::new(),
    );
    let mut sess = kc_user_session(10, "sub-carol", "carol@example.com");
    sess.lang = Some("fr".into());
    let (cookie, csrf) = seed_session(&state, sess).await;
    let app = build_router(Arc::clone(&state));

    // Save Auto (lang_pref = "") while browser sends Accept-Language: fr-FR
    let auto_resp = app
        .clone()
        .oneshot(
            Request::post("/api/v1/site/account")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::ACCEPT_LANGUAGE, "fr-FR,fr;q=0.9")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"action":"save_preferences","lang_pref":""}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(auto_resp.status(), StatusCode::OK);
    let auto_json = body_json(auto_resp).await;
    assert_eq!(auto_json["ok"], true);
    assert_eq!(auto_json["langPref"], "");
    assert_eq!(auto_json["lang"], "fr");

    // Switching Accept-Language to en-US in the same session must follow Accept-Language live
    let next_boot = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .header(header::COOKIE, &cookie)
                .header(header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(next_boot.status(), StatusCode::OK);
    let boot = body_json(next_boot).await;
    assert_eq!(boot["lang"], "en");
    assert_eq!(boot["uiLang"], "en");
}

#[tokio::test]
async fn site_bootstrap_honors_query_lang_case_insensitively_and_rejects_bad_qvalues() {
    let state = make_public_state(
        HashMap::new(),
        HashMap::from([(
            "cookie_consent_en".into(),
            "Configured EN cookie consent".into(),
        )]),
    );
    let app = build_router(Arc::clone(&state));

    // Lowercase and uppercase ?lang= override Accept-Language on /api/v1/site/bootstrap
    for uri in [
        "/api/v1/site/bootstrap?lang=fr",
        "/api/v1/site/bootstrap?lang=FR",
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::get(uri)
                    .header(header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK, "{uri}");
        let json = body_json(resp).await;
        assert_eq!(json["lang"], "fr", "{uri}");
        assert_eq!(json["uiLang"], "fr", "{uri}");
    }

    // ?lang=ES falls back to cookie_consent_en via ui_lang ("en")
    let es_resp = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap?lang=ES")
                .header(header::ACCEPT_LANGUAGE, "fr-FR,fr;q=0.9")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(es_resp.status(), StatusCode::OK);
    let es_json = body_json(es_resp).await;
    assert_eq!(es_json["lang"], "es");
    assert_eq!(es_json["uiLang"], "en");
    assert_eq!(
        es_json["cookieConsent"]["message"],
        "Configured EN cookie consent"
    );

    // Invalid RFC 9110 q= values must not be promoted to q=1.0
    for header_val in [
        "fr;q=NaN,en;q=0.9",
        "fr;q=abc,en;q=0.9",
        "fr;q=Infinity,en;q=0.9",
        "fr;q=1.5,en;q=0.9",
        "fr;q=-0.2,en;q=0.5",
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::get("/api/v1/site/bootstrap")
                    .header(header::ACCEPT_LANGUAGE, header_val)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK, "{header_val}");
        let json = body_json(resp).await;
        assert_eq!(json["lang"], "en", "unexpected lang for {header_val}");
    }
}
