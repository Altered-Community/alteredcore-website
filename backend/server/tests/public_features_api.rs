mod common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicUsize, Ordering};

use axum::{Form, Router};
use axum::body::Body;
use axum::extract::{Path, Query};
use axum::http::{HeaderMap, HeaderValue, Method, Request, StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use serde_json::{Value, json};
use tower::ServiceExt;

use alteredcore_server::auth::session::SessionData;
use alteredcore_server::build_router;
use common::{
    TINY_PNG, body_bytes, body_json, build_multipart_body, kc_user_session, make_public_state,
    seed_session, spawn_mock_server, super_admin_session,
};

type FormPairs = Vec<(String, String)>;

/// `/api/v2/search` knowing one card, `ALT_TEST_B_AX_04_U_1`; records the forms it receives.
fn mock_search_api(forms: Arc<Mutex<Vec<FormPairs>>>) -> Router {
    Router::new().route(
        "/api/v2/search",
        post(move |Form(form): Form<FormPairs>| async move {
            let asked = form
                .iter()
                .any(|(k, v)| k == "ref[]" && v == "ALT_TEST_B_AX_04_U_1");
            forms.lock().unwrap().push(form);
            let card = json!({
                "kind": "unique",
                "reference": "ALT_TEST_B_AX_04_U_1",
                "name": { "en_US": "Fixture Card" },
                "set": { "reference": "TEST", "name": "Test" },
                "faction": { "code": "AX", "name": "Axiom" },
                "mainCost": 2,
            });
            let cards = if asked { vec![card] } else { vec![] };
            axum::Json(json!({ "iter": { "total": cards.len() }, "cards": cards }))
        }),
    )
}

#[tokio::test]
async fn cards_ownership_search_filters_owned_uniques_with_search_api() {
    let forms = Arc::new(Mutex::new(Vec::new()));
    let search_url = spawn_mock_server(mock_search_api(Arc::clone(&forms))).await;

    // The Ownership API leaves the owned Unique out of its filtered answers.
    let mock_ownership = Router::new().route(
        "/api/collection",
        get(|Query(q): Query<HashMap<String, String>>| async move {
            let is_unfiltered = !q.keys().any(|k| {
                k.starts_with("faction")
                    || k.starts_with("mainCost")
                    || k.starts_with("rarity")
                    || k.starts_with("cardType")
            });
            if is_unfiltered {
                axum::Json(json!([
                    {
                        "cardReference": "ALT_CORE_B_AX_01_C",
                        "quantity": 3,
                        "faction": "AX",
                        "rarity": "COMMON",
                        "cardType": "CHARACTER",
                        "mainCost": 2,
                        "name": "Regular Axiom"
                    },
                    {
                        "cardReference": "ALT_TEST_B_AX_04_U_1",
                        "quantity": 1,
                        "faction": "AX",
                        "rarity": "UNIQUE",
                        "cardType": "CHARACTER"
                    }
                ]))
            } else {
                axum::Json(json!([
                    {
                        "cardReference": "ALT_CORE_B_AX_01_C",
                        "quantity": 3,
                        "faction": "AX",
                        "rarity": "COMMON",
                        "cardType": "CHARACTER",
                        "mainCost": 2,
                        "name": "Regular Axiom"
                    }
                ]))
            }
        }),
    );
    let ownership_url = spawn_mock_server(mock_ownership).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("OWNERSHIP_API_URL".into(), ownership_url),
            ("UNIQUES_API_URL".into(), search_url),
        ]),
        HashMap::new(),
    );
    let (cookie, _) = seed_session(
        &state,
        kc_user_session(20, "sub-owner", "owner@example.com"),
    )
    .await;
    let app = build_router(Arc::clone(&state));

    // 1. A filtered query asks SearchApi which owned Uniques match.
    let resp = app
        .clone()
        .oneshot(
            Request::get(
                "/api/cards/ownership-search?rarity[]=UNIQUE&faction[]=AX&mainCost[gte]=1",
            )
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let payload = body_json(resp).await;
    let items = payload["member"].as_array().unwrap();
    let refs: Vec<&str> = items
        .iter()
        .filter_map(|i| i["reference"].as_str())
        .collect();
    assert!(
        refs.contains(&"ALT_CORE_B_AX_01_C"),
        "regular card should be present: {refs:?}"
    );
    assert!(
        refs.contains(&"ALT_TEST_B_AX_04_U_1"),
        "owned Unique should be described by SearchApi: {refs:?}"
    );
    let unique_item = items
        .iter()
        .find(|i| i["reference"] == "ALT_TEST_B_AX_04_U_1")
        .unwrap();
    assert_eq!(unique_item["isUnique"], true);
    assert_eq!(unique_item["name"], "Fixture Card");
    assert_eq!(unique_item["faction"], "AX");
    assert_eq!(unique_item["mainCost"], 2);
    let pair = |k: &str, v: &str| (k.to_string(), v.to_string());
    assert_eq!(
        std::mem::take(&mut *forms.lock().unwrap()),
        [vec![
            pair("limit", "200"),
            pair("ref[]", "ALT_TEST_B_AX_04_U_1"),
            pair("kind", "unique"),
            pair("faction[]", "AX"),
            pair("mainCost[gte]", "1"),
        ]]
    );

    // 2. Query for rarity[]=COMMON must exclude owned Unique ALT_TEST_B_AX_04_U_1
    let resp_common = app
        .clone()
        .oneshot(
            Request::get("/api/cards/ownership-search?rarity[]=COMMON")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp_common.status(), StatusCode::OK);
    let common_refs: Vec<String> = body_json(resp_common).await["member"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|i| i["reference"].as_str().map(str::to_string))
        .collect();
    assert!(
        !common_refs.iter().any(|r| r == "ALT_TEST_B_AX_04_U_1"),
        "COMMON rarity filter must exclude owned Unique: {common_refs:?}"
    );
    assert!(forms.lock().unwrap().is_empty());
}

#[tokio::test]
async fn cards_frontier_format_oembed_deck_image_and_rebuilder() {
    let mock_decks = Router::new()
        .route(
            "/api/decks/01960000-0000-7000-8000-000000000001",
            get(|| async {
                axum::Json(json!({
                    "id": "01960000-0000-7000-8000-000000000001",
                    "name": "Axiom Ramp",
                    "authorName": "Alice",
                    "isPublic": true,
                    "updatedAt": "2026-06-01T12:00:00Z",
                    "cards": [
                        { "cardReference": "ALT_CORE_B_AX_01_C", "quantity": 1, "cardTypeReference": "HERO", "name": "Sierra & Oddball" }
                    ]
                }))
            }),
        )
        .route(
            "/api/decks",
            get(|headers: HeaderMap| async move {
                if headers
                    .get(header::AUTHORIZATION)
                    .and_then(|v| v.to_str().ok())
                    == Some("Bearer expired-token")
                {
                    return (
                        StatusCode::UNAUTHORIZED,
                        axum::Json(json!({ "error": "expired" })),
                    )
                        .into_response();
                }
                axum::Json(json!({
                    "member": [
                        { "id": "deck-1" },
                        { "id": "deck-2" }
                    ]
                }))
                .into_response()
            }),
        );
    let decks_url = spawn_mock_server(mock_decks).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("DECKS_API_URL".into(), decks_url),
        ]),
        HashMap::from([("uniques_frontier_format".into(), "frontier-s1".into())]),
    );
    let app = build_router(Arc::clone(&state));

    // 1. OPTIONS & GET /api/cards/frontier-format (+ legacy /papi/core-altered-cards alias)
    let opt = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::OPTIONS)
                .uri("/api/cards/frontier-format")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(opt.status(), StatusCode::NO_CONTENT);
    assert_eq!(
        opt.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(),
        "*"
    );

    let ff = app
        .clone()
        .oneshot(
            Request::get("/papi/core-altered-cards/frontier-format")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ff.status(), StatusCode::OK);
    assert_eq!(
        ff.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).unwrap(),
        "*"
    );
    assert_eq!(body_json(ff).await["frontierFormat"], "frontier-s1");

    // HEAD /api/cards/frontier-format preserves status & headers with an empty body
    let ff_head = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::HEAD)
                .uri("/api/cards/frontier-format")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ff_head.status(), StatusCode::OK);
    assert_eq!(
        ff_head
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .unwrap(),
        "*"
    );
    assert!(
        body_bytes(ff_head).await.is_empty(),
        "HEAD response must strip body"
    );

    // 2. GET /api/cards/deck-oembed
    let oembed = app
        .clone()
        .oneshot(
            Request::get("/api/cards/deck-oembed?id=01960000-0000-7000-8000-000000000001")
                .header(header::HOST, "alteredcore.org")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(oembed.status(), StatusCode::OK);
    assert_eq!(oembed.headers().get(header::VARY).unwrap(), "Host");
    let oe_json = body_json(oembed).await;
    assert_eq!(oe_json["type"], "link");
    assert_eq!(oe_json["version"], "1.0");
    assert_eq!(oe_json["title"], "Axiom Ramp");
    assert_eq!(oe_json["provider_name"], "AlteredCore Test");

    // 3. POST /api/cards/deck-image enforces CSRF (403 without token; 400 with token + invalid deck)
    let (guest_cookie, guest_csrf) = seed_session(&state, SessionData::default()).await;
    let no_csrf_img = app
        .clone()
        .oneshot(
            Request::post("/api/cards/deck-image")
                .header(header::COOKIE, &guest_cookie)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"name":"empty","cards":[]}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(no_csrf_img.status(), StatusCode::FORBIDDEN);

    let bad_img = app
        .clone()
        .oneshot(
            Request::post("/api/cards/deck-image")
                .header(header::COOKIE, &guest_cookie)
                .header("x-csrf-token", &guest_csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"name":"empty","cards":[]}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_img.status(), StatusCode::BAD_REQUEST);

    // 4. GET /api/rebuilder/my-deck-ids
    let (cookie, _) = seed_session(
        &state,
        kc_user_session(30, "sub-builder", "builder@example.com"),
    )
    .await;
    let ids_resp = app
        .clone()
        .oneshot(
            Request::get("/api/rebuilder/my-deck-ids")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ids_resp.status(), StatusCode::OK);
    assert_eq!(
        body_json(ids_resp).await["ids"],
        json!(["deck-1", "deck-2"])
    );
}

#[tokio::test]
async fn ownership_boosters_tournaments_deckfmt_events_and_deck_vote() {
    let mock_ownership = Router::new()
        .route(
            "/api/boosters",
            get(|| async {
                axum::Json(json!([{ "boosterTypeKey": "CORE_KS", "quantity": 2 }]))
            }),
        )
        .route(
            "/api/boosters/{key}/open",
            post(|Path(key): Path<String>, axum::Json(body): axum::Json<Value>| async move {
                assert_eq!(key, "CORE_KS");
                assert_eq!(body["quantity"], 1);
                axum::Json(json!({ "cards": [{ "reference": "ALT_CORE_B_AX_01_C" }] }))
            }),
        );
    let ownership_url = spawn_mock_server(mock_ownership).await;

    let mock_gameapi = Router::new()
        .route(
            "/api/tournaments",
            get(|| async {
                axum::Json(json!({
                    "tournaments": [{
                        "tournamentParentId": "42",
                        "tournamentParentName": "Paris Open",
                        "mode": "standard",
                        "status": "finished",
                        "totalPlayers": 16,
                        "totalGames": 32
                    }]
                }))
            }),
        )
        .route(
            "/api/tournaments/42/players",
            get(|| async {
                axum::Json(json!({
                    "players": [{
                        "bgaId": "p1",
                        "bgaName": "Alice",
                        "faction": "YZ",
                        "wins": 4,
                        "losses": 0,
                        "decks": [{
                            "deck": "IBAg3gh24LwQ",
                            "games": 4
                        }]
                    }]
                }))
            }),
        );
    let gameapi_url = spawn_mock_server(mock_gameapi).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("OWNERSHIP_API_URL".into(), ownership_url),
            ("TOURNAMENTS_API_URL".into(), gameapi_url),
        ]),
        HashMap::new(),
    );
    let (cookie, csrf) = seed_session(
        &state,
        kc_user_session(40, "sub-player", "player@example.com"),
    )
    .await;
    let app = build_router(Arc::clone(&state));

    // 1. Ownership boosters-list & boosters-open
    let bl = app
        .clone()
        .oneshot(
            Request::get("/api/ownership/boosters-list")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bl.status(), StatusCode::OK);
    assert_eq!(body_json(bl).await[0]["boosterTypeKey"], "CORE_KS");

    let bo_bad = app
        .clone()
        .oneshot(
            Request::post("/api/ownership/boosters-open")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"boosterTypeKey":"../evil"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bo_bad.status(), StatusCode::BAD_REQUEST);

    let bo_ok = app
        .clone()
        .oneshot(
            Request::post("/api/ownership/boosters-open")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"boosterTypeKey":"CORE_KS","quantity":1}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bo_ok.status(), StatusCode::OK);

    // 2. Tournaments list & detail with real deckfmt binary bitstream decoding
    let tr_list = app
        .clone()
        .oneshot(
            Request::get("/api/tournaments/list")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(tr_list.status(), StatusCode::OK);
    let tr_list_json = body_json(tr_list).await;
    assert_eq!(tr_list_json["loggedIn"], true);
    assert_eq!(tr_list_json["tournaments"][0]["name"], "Paris Open");

    let tr_detail = app
        .clone()
        .oneshot(
            Request::get("/api/tournaments/detail?id=42")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(tr_detail.status(), StatusCode::OK);
    let td = body_json(tr_detail).await;
    assert_eq!(td["loggedIn"], true);
    let decoded_cards = td["players"][0]["decks"][0]["cards"].as_array().unwrap();
    let card_refs: Vec<&str> = decoded_cards
        .iter()
        .filter_map(|c| c["reference"].as_str())
        .collect();
    assert_eq!(
        card_refs,
        vec![
            "ALT_CORE_B_YZ_02_C",
            "ALT_CORE_B_LY_28_C",
            "ALT_CORE_B_NE_01_C",
        ],
        "deckfmt must decode binary bitstream into exact card references"
    );

    // 3. Events without ATT_API_KEY -> 503 NO_API_KEY (GET and HEAD allowed, HEAD strips body); state -> 200
    let ev_no_key = app
        .clone()
        .oneshot(
            Request::get("/api/events/events")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ev_no_key.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(body_json(ev_no_key).await["code"], "NO_API_KEY");

    let ev_head = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::HEAD)
                .uri("/api/events/events")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ev_head.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert!(body_bytes(ev_head).await.is_empty());

    let ev_state = app
        .clone()
        .oneshot(
            Request::get("/api/events/state")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ev_state.status(), StatusCode::OK);
    let ev_json = body_json(ev_state).await;
    assert!(ev_json["frontierSeasons"].is_array());
    assert!(ev_json["eventBrands"].is_array());

    // 4. Deck-vote state (closed by default) & vote rejected with 409
    let dcv_state_resp = app
        .clone()
        .oneshot(
            Request::get("/api/deck-vote/state")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dcv_state_resp.status(), StatusCode::OK);
    assert_eq!(body_json(dcv_state_resp).await["state"], "closed");

    let dcv_vote = app
        .clone()
        .oneshot(
            Request::post("/api/deck-vote/vote")
                .header(header::COOKIE, &cookie)
                .header("x-csrf-token", &csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"deckId":"d1","tier":5,"frustrating":false}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dcv_vote.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn card_referential_proxy_allowlist_frontier_sync_source_art_and_uploads() {
    let cardapi_hits = Arc::new(AtomicUsize::new(0));
    let ch = Arc::clone(&cardapi_hits);

    let mock_cardapi = Router::new()
        .route(
            "/api/admin/sets",
            get(|headers: HeaderMap| async move {
                assert_eq!(headers.get("x-api-key").unwrap(), "secret-cardapi-key");
                axum::Json(json!({ "items": [{ "reference": "CORE", "name": "Beyond the Gates" }] }))
            }),
        )
        .route(
            "/api/cards/{reference}",
            get(move |headers: HeaderMap, Path(r): Path<String>| {
                let ch = Arc::clone(&ch);
                async move {
                    ch.fetch_add(1, Ordering::SeqCst);
                    assert_eq!(headers.get("x-api-key").unwrap(), "secret-cardapi-key");
                    assert_eq!(headers.get("x-actor").unwrap(), "local-admin");
                    assert!(
                        headers
                            .get("x-actor-readable-domains")
                            .and_then(|v| v.to_str().ok())
                            .is_some_and(|v| v.contains("cards")),
                        "GET routes must forward X-Actor-Readable-Domains"
                    );
                    axum::Json(json!({ "reference": r, "isPublic": true }))
                }
            }),
        )
        .route(
            "/api/admin/formats/frontier/seasons/{id}/activate",
            post(|Path(id): Path<String>| async move {
                axum::Json(json!({
                    "id": id,
                    "active": true,
                    "allowlistId": "frontier-s2"
                }))
            }),
        )
        .route(
            "/api/admin/history/changes/{id}/revert",
            post(|Path(id): Path<String>| async move {
                axum::Json(json!({ "reverted": id }))
            }),
        )
        .route(
            "/api/admin/prints/{reference}/source-art",
            get(|headers: HeaderMap, Path(r): Path<String>| async move {
                assert!(
                    headers
                        .get("x-actor-readable-domains")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|v| v.contains("cards")),
                    "source-art must forward X-Actor-Readable-Domains"
                );
                if r == "ALT_BAD_B_AX_01_C" {
                    let mut resp = (StatusCode::OK, "<html>nope</html>").into_response();
                    resp.headers_mut().insert(
                        header::CONTENT_TYPE,
                        HeaderValue::from_static("text/html"),
                    );
                    return resp;
                }
                let mut resp = (StatusCode::OK, TINY_PNG.to_vec()).into_response();
                resp.headers_mut()
                    .insert(header::CONTENT_TYPE, HeaderValue::from_static("image/png"));
                resp.headers_mut()
                    .insert("x-source-color-space", HeaderValue::from_static("srgb"));
                resp
            }),
        )
        .route(
            "/api/admin/prints/{reference}/images",
            post(|headers: HeaderMap, Path(r): Path<String>| async move {
                assert_eq!(headers.get("x-api-key").unwrap(), "secret-cardapi-key");
                assert_eq!(headers.get("x-actor").unwrap(), "local-admin");
                assert!(
                    headers
                        .get("x-actor-readable-domains")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|v| v.contains("cards")),
                    "upload-images must forward X-Actor-Readable-Domains"
                );
                assert!(
                    headers
                        .get("x-actor-editable-domains")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|v| v.contains("cards")),
                    "upload-images must forward X-Actor-Editable-Domains"
                );
                assert_eq!(
                    headers
                        .get("x-actor-can-publish-cards")
                        .and_then(|v| v.to_str().ok()),
                    Some("true"),
                    "upload-images must forward X-Actor-Can-Publish-Cards"
                );
                axum::Json(json!({ "uploaded": r }))
            }),
        )
        .route(
            "/api/admin/prints/{reference}",
            axum::routing::delete(
                |headers: HeaderMap,
                 Path(r): Path<String>,
                 axum::extract::RawQuery(query): axum::extract::RawQuery| async move {
                    assert_eq!(headers.get("x-actor-can-publish-cards").unwrap(), "true");
                    axum::Json(json!({ "deleted": r, "query": query }))
                },
            ),
        )
        .route(
            "/api/admin/sets/{reference}/logo",
            post(|headers: HeaderMap, Path(r): Path<String>| async move {
                assert!(
                    headers
                        .get("x-actor-editable-domains")
                        .and_then(|v| v.to_str().ok())
                        .is_some_and(|v| v.contains("catalog")),
                    "upload-logo must forward X-Actor-Editable-Domains"
                );
                axum::Json(json!({ "logoUpdated": r }))
            }),
        );
    let cardapi_url = spawn_mock_server(mock_cardapi).await;

    let state = make_public_state(
        HashMap::from([
            ("CARDAPI_URL".into(), cardapi_url),
            ("CARDAPI_ADMIN_KEY".into(), "secret-cardapi-key".into()),
        ]),
        HashMap::new(),
    );
    let (admin_cookie, admin_csrf) = seed_session(&state, super_admin_session()).await;
    let app = build_router(Arc::clone(&state));

    // 1. Unauthenticated -> 401
    let unauth = app
        .clone()
        .oneshot(
            Request::get("/api/card-referential/context")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(unauth.status(), StatusCode::UNAUTHORIZED);

    // 2. Context returns super admin permissions + configured flag
    let ctx_resp = app
        .clone()
        .oneshot(
            Request::get("/api/card-referential/context")
                .header(header::COOKIE, &admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ctx_resp.status(), StatusCode::OK);
    let ctx_json = body_json(ctx_resp).await;
    assert_eq!(ctx_json["configured"], true);
    assert_eq!(ctx_json["sections"]["cards"]["canPublish"], true);
    assert_eq!(ctx_json["sections"]["cards"]["canDelete"], true);
    assert_eq!(ctx_json["sections"]["catalog"]["canDelete"], true);
    assert_eq!(ctx_json["sections"]["formats"]["canEdit"], true);

    // 3. Allowed CardApi read route -> 200; disallowed route -> 404 without hitting CardApi
    let ok_get = app
        .clone()
        .oneshot(
            Request::get("/api/card-referential/cardapi?path=/api/cards/ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_get.status(), StatusCode::OK);
    assert_eq!(body_json(ok_get).await["reference"], "ALT_CORE_B_AX_01_C");
    assert_eq!(cardapi_hits.load(Ordering::SeqCst), 1);

    let denied_route = app
        .clone()
        .oneshot(
            Request::get("/api/card-referential/cardapi?path=/api/admin/secret")
                .header(header::COOKIE, &admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(denied_route.status(), StatusCode::NOT_FOUND);
    assert_eq!(body_json(denied_route).await["error"], "route_not_allowed");
    assert_eq!(cardapi_hits.load(Ordering::SeqCst), 1);

    // 4. Frontier season activation immediately syncs `uniques_frontier_format` in settings cache
    let activate = app
        .clone()
        .oneshot(
            Request::post(
                "/api/card-referential/cardapi?path=/api/admin/formats/frontier/seasons/s2/activate",
            )
            .header(header::COOKIE, &admin_cookie)
            .header("x-csrf-token", &admin_csrf)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{}"))
            .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(activate.status(), StatusCode::OK);
    assert_eq!(
        state.settings.get("uniques_frontier_format", "").await,
        "frontier-s2"
    );

    // 4b. Deletion: CSRF required, the dry run and the reason reach CardApi
    let delete_uri = "/api/card-referential/cardapi?path=/api/admin/prints/ALT_CORE_B_AX_90_C&reason=typo&dryRun=true";
    for (csrf, status) in [
        ("wrong", StatusCode::FORBIDDEN),
        (admin_csrf.as_str(), StatusCode::OK),
    ] {
        let del = app
            .clone()
            .oneshot(
                Request::delete(delete_uri)
                    .header(header::COOKIE, &admin_cookie)
                    .header("x-csrf-token", csrf)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(del.status(), status);
        if status == StatusCode::OK {
            let deleted = body_json(del).await;
            assert_eq!(deleted["deleted"], "ALT_CORE_B_AX_90_C");
            let query = deleted["query"].as_str().unwrap();
            assert!(query.contains("dryRun=true") && query.contains("reason=typo"));
        }
    }

    // 5. Revert endpoint
    let rev = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/revert")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"kind":"change","id":77,"reason":"rollback"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(rev.status(), StatusCode::OK);
    assert_eq!(body_json(rev).await["reverted"], "77");

    // 6. source-art relays PNG + color-space header & rejects disallowed MIME
    let art_ok = app
        .clone()
        .oneshot(
            Request::get("/api/card-referential/source-art?reference=ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(art_ok.status(), StatusCode::OK);
    assert_eq!(art_ok.headers().get(header::CONTENT_TYPE).unwrap(), "image/png");
    assert_eq!(art_ok.headers().get("x-source-color-space").unwrap(), "srgb");
    assert_eq!(body_bytes(art_ok).await, TINY_PNG);

    let art_bad = app
        .clone()
        .oneshot(
            Request::get("/api/card-referential/source-art?reference=ALT_BAD_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(art_bad.status(), StatusCode::BAD_GATEWAY);
    assert_eq!(
        body_json(art_bad).await["error"],
        "invalid_upstream_media_type"
    );

    // 7. upload-images enforces X-CSRF-Token BEFORE multipart validation, rejects duplicate/excess
    //    slots & spoofed magic bytes, and forwards valid PNG
    let bnd = "----acTestBoundary123";
    let spoofed_no_csrf_mp = build_multipart_body(
        bnd,
        &[("csrf_token", &admin_csrf)],
        &[("sd_en", "bad.png", "image/png", b"<html>not-an-image</html>")],
    );
    let up_no_csrf = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-images?reference=ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(spoofed_no_csrf_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(up_no_csrf.status(), StatusCode::FORBIDDEN);
    assert_eq!(body_json(up_no_csrf).await["error"], "csrf");

    let dup_slot_mp = build_multipart_body(
        bnd,
        &[],
        &[
            ("sd_en", "a.png", "image/png", TINY_PNG),
            ("sd_en", "b.png", "image/png", TINY_PNG),
        ],
    );
    let up_dup = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-images?reference=ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(dup_slot_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(up_dup.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body_json(up_dup).await["error"], "duplicate_slot");

    let many_fields: Vec<(&str, &str)> = (0..35).map(|_| ("extra", "x")).collect();
    let too_many_mp = build_multipart_body(bnd, &many_fields, &[]);
    let up_many = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-images?reference=ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(too_many_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(up_many.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body_json(up_many).await["error"], "too_many_fields");

    let spoofed_mp = build_multipart_body(
        bnd,
        &[],
        &[("hd_en", "fake.png", "image/png", b"NOT_A_PNG_HEADER_AT_ALL")],
    );
    let up_bad = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-images?reference=ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(spoofed_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(up_bad.status(), StatusCode::UNPROCESSABLE_ENTITY);

    let valid_mp = build_multipart_body(
        bnd,
        &[],
        &[("hd_en", "card.png", "image/png", TINY_PNG)],
    );
    let up_ok = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-images?reference=ALT_CORE_B_AX_01_C")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(valid_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(up_ok.status(), StatusCode::OK);
    assert_eq!(body_json(up_ok).await["uploaded"], "ALT_CORE_B_AX_01_C");

    // 8. upload-logo enforces X-CSRF-Token pre-multipart, rejects XSS/CSS-URL SVGs, and forwards safe SVG
    let logo_no_csrf = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-logo?reference=CORE")
                .header(header::COOKIE, &admin_cookie)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(build_multipart_body(
                    bnd,
                    &[],
                    &[("file", "evil.svg", "image/svg+xml", b"<svg/onload=alert(1)>")],
                )))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logo_no_csrf.status(), StatusCode::FORBIDDEN);
    assert_eq!(body_json(logo_no_csrf).await["error"], "csrf");

    let xss_svg_mp = build_multipart_body(
        bnd,
        &[],
        &[(
            "file",
            "evil.svg",
            "image/svg+xml",
            b"<svg/onload=alert(1)>",
        )],
    );
    let logo_bad = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-logo?reference=CORE")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(xss_svg_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logo_bad.status(), StatusCode::UNPROCESSABLE_ENTITY);

    let css_image_set_svg_mp = build_multipart_body(
        bnd,
        &[],
        &[(
            "file",
            "css-url.svg",
            "image/svg+xml",
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:image-set('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
        )],
    );
    let logo_css_bad = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-logo?reference=CORE")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(css_image_set_svg_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logo_css_bad.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(body_json(logo_css_bad).await["error"], "unsafe_svg");

    let safe_svg_mp = build_multipart_body(
        bnd,
        &[],
        &[(
            "file",
            "core.svg",
            "image/svg+xml",
            b"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><rect width=\"10\" height=\"10\"/></svg>",
        )],
    );
    let logo_ok = app
        .clone()
        .oneshot(
            Request::post("/api/card-referential/upload-logo?reference=CORE")
                .header(header::COOKIE, &admin_cookie)
                .header("x-csrf-token", &admin_csrf)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={bnd}"),
                )
                .body(Body::from(safe_svg_mp))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(logo_ok.status(), StatusCode::OK);
    assert_eq!(body_json(logo_ok).await["logoUpdated"], "CORE");
}

#[tokio::test]
async fn break_glass_super_admin_in_keycloak_mode_does_not_emit_auth_expired_header() {
    let mock_collection = Router::new().route(
        "/api/collection",
        get(|| async { axum::Json(json!([])) }),
    );
    let col_url = spawn_mock_server(mock_collection).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "http://kc.invalid".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("KC_CLIENT_SECRET".into(), "secret".into()),
            ("COLLECTION_API_URL".into(), col_url),
        ]),
        HashMap::new(),
    );
    let (admin_cookie, _) = seed_session(&state, super_admin_session()).await;
    let app = build_router(Arc::clone(&state));

    // Break-glass local Super Admin in Keycloak mode gets 401 WITHOUT X-Ac-Auth-State: unauthenticated
    for path in [
        "/api/cards/favorites-search",
        "/api/v1/services/collection/api/collection",
        "/api/v1/site/account",
    ] {
        let admin_resp = app
            .clone()
            .oneshot(
                Request::get(path)
                    .header(header::COOKIE, &admin_cookie)
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(admin_resp.status(), StatusCode::UNAUTHORIZED, "{path}");
        assert!(
            admin_resp.headers().get("x-ac-auth-state").is_none(),
            "{path} must NOT emit X-Ac-Auth-State: unauthenticated for active break-glass Super Admin"
        );

        // Unauthenticated guest still receives X-Ac-Auth-State: unauthenticated
        let guest_resp = app
            .clone()
            .oneshot(Request::get(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(guest_resp.status(), StatusCode::UNAUTHORIZED, "{path} guest");
        assert_eq!(
            guest_resp
                .headers()
                .get("x-ac-auth-state")
                .and_then(|v| v.to_str().ok()),
            Some("unauthenticated"),
            "{path} guest must still receive X-Ac-Auth-State: unauthenticated"
        );
    }
}

#[tokio::test]
async fn ownership_search_degrades_gracefully_when_search_api_fails() {
    let failing_search = Router::new().route(
        "/api/v2/search",
        post(|| async { (StatusCode::SERVICE_UNAVAILABLE, "down") }),
    );
    let search_url = spawn_mock_server(failing_search).await;

    let mock_ownership = Router::new().route(
        "/api/collection",
        get(|Query(q): Query<HashMap<String, String>>| async move {
            let is_unfiltered = !q.keys().any(|k| k.starts_with("faction"));
            let common = json!({
                "cardReference": "ALT_TEST_B_AX_01_C",
                "quantity": 3,
                "card": {
                    "reference": "ALT_TEST_B_AX_01_C",
                    "name": "Kelon",
                    "mainFaction": { "reference": "AX" },
                    "rarity": { "reference": "COMMON" },
                    "elements": { "MAIN_COST": "1" },
                }
            });
            let unique = json!({
                "cardReference": "ALT_TEST_B_AX_04_U_1",
                "quantity": 1,
                "isUnique": true,
            });
            let list = if is_unfiltered {
                vec![common, unique]
            } else {
                vec![common]
            };
            axum::Json(list)
        }),
    );
    let ownership_url = spawn_mock_server(mock_ownership).await;

    let state = make_public_state(
        HashMap::from([
            ("UNIQUES_API_URL".into(), search_url),
            ("OWNERSHIP_API_URL".into(), ownership_url),
            ("KC_URL".into(), "http://kc.invalid".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("KC_CLIENT_SECRET".into(), "secret".into()),
        ]),
        HashMap::new(),
    );
    let (cookie, _) = seed_session(
        &state,
        kc_user_session(20, "sub-owner", "owner@example.com"),
    )
    .await;
    let app = build_router(state);

    let resp = app
        .oneshot(
            Request::get("/api/cards/ownership-search?faction[]=AX&locale=en")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let json = body_json(resp).await;
    assert_eq!(json["degraded"], true);
    let members = json["member"].as_array().unwrap();
    assert_eq!(members.len(), 1);
    assert_eq!(members[0]["reference"], "ALT_TEST_B_AX_01_C");
}

#[tokio::test]
async fn deck_image_coalesces_search_api_batch_and_sets_no_store_when_incomplete() {
    let batch_calls = Arc::new(AtomicUsize::new(0));
    let bc = Arc::clone(&batch_calls);
    let fail_search = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let fs = Arc::clone(&fail_search);

    let mock_search = Router::new().route(
        "/api/v2/search",
        post(move |Form(form): Form<FormPairs>| {
            let bc = Arc::clone(&bc);
            let fs = Arc::clone(&fs);
            async move {
                bc.fetch_add(1, Ordering::SeqCst);
                if fs.load(Ordering::SeqCst) {
                    return (StatusCode::SERVICE_UNAVAILABLE, "down").into_response();
                }
                let refs: Vec<String> = form
                    .into_iter()
                    .filter_map(|(k, v)| (k == "ref[]").then_some(v))
                    .collect();
                let cards: Vec<Value> = refs
                    .into_iter()
                    .map(|r| {
                        json!({
                            "reference": r,
                            "name": { "en_US": "Mock Card" },
                            "rarity": { "reference": if r.contains("_U_") { "UNIQUE" } else { "COMMON" } },
                            "cardType": { "reference": "CHARACTER" },
                            "faction": { "code": "AX", "name": "Axiom" },
                            "set": { "reference": "CORE", "name": "Core" },
                            "mainCost": 2,
                            "recallCost": 2,
                            "forestPower": 2,
                            "mountainPower": 2,
                            "oceanPower": 2,
                        })
                    })
                    .collect();
                (
                    StatusCode::OK,
                    axum::Json(json!({ "iter": { "total": cards.len() }, "cards": cards })),
                )
                    .into_response()
            }
        }),
    );
    let search_url = spawn_mock_server(mock_search).await;

    let mock_decks = Router::new().route(
        "/api/decks/{id}",
        get(|Path(id): Path<String>| async move {
            axum::Json(json!({
                "id": id,
                "name": "Coalesced Deck",
                "authorName": "Alice",
                "isPublic": true,
                "updatedAt": "2026-06-01T12:00:00Z",
                "cards": [
                    { "cardReference": "ALT_CORE_B_AX_01_C", "quantity": 1, "cardTypeReference": "HERO", "name": "Sierra & Oddball", "faction": "AX" },
                    { "cardReference": "ALT_CORE_B_AX_05_C", "quantity": 3, "cardTypeReference": "CHARACTER", "name": "Kelon", "faction": "AX" },
                    { "cardReference": "ALT_CORE_B_AX_04_U_1", "quantity": 1, "cardTypeReference": "CHARACTER", "rarity": "UNIQUE", "faction": "AX" }
                ]
            }))
        }),
    );
    let decks_url = spawn_mock_server(mock_decks).await;

    let repo_root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .to_string_lossy()
        .into_owned();
    let state = make_public_state(
        HashMap::from([
            ("AC_SITE_ROOT".into(), repo_root),
            ("UNIQUES_API_URL".into(), search_url),
            ("DECKS_API_URL".into(), decks_url),
        ]),
        HashMap::new(),
    );
    let app = build_router(Arc::clone(&state));

    // 1. Healthy SearchApi: both missing non-Unique meta and Unique must be fetched in ONE SearchApi batch round-trip
    let ok_resp = app
        .clone()
        .oneshot(
            Request::get("/api/cards/deck-image?id=01960000-0000-7000-8000-000000000011&lang=en")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ok_resp.status(), StatusCode::OK);
    assert_eq!(
        batch_calls.load(Ordering::SeqCst),
        1,
        "fetch_card_meta and fetch_uniques must coalesce into 1 SearchApi batch call"
    );

    // 2. Failing SearchApi: incomplete render MUST send Cache-Control: private, no-store
    fail_search.store(true, Ordering::SeqCst);
    let degraded_resp = app
        .oneshot(
            Request::get("/api/cards/deck-image?id=01960000-0000-7000-8000-000000000012&lang=en")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(degraded_resp.status(), StatusCode::OK);
    assert_eq!(
        degraded_resp
            .headers()
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("private, no-store"),
        "incomplete deck-image render must NEVER be publicly cached"
    );
}

#[tokio::test]
async fn frontier_format_resolves_from_cardapi_and_never_emits_bare_frontier() {
    let cardapi_hits = Arc::new(AtomicUsize::new(0));
    let hits_clone = Arc::clone(&cardapi_hits);
    let mock_cardapi = Router::new().route(
        "/api/formats/frontier/current-season",
        get(move || {
            let hits = Arc::clone(&hits_clone);
            async move {
                hits.fetch_add(1, Ordering::SeqCst);
                axum::Json(json!({
                    "format": "frontier",
                    "season": "S5",
                    "label": "Saison 5",
                    "allowlistId": "frontier_s05"
                }))
            }
        }),
    );
    let cardapi_url = spawn_mock_server(mock_cardapi).await;

    // 1. With CARDAPI_URL set and empty settings -> resolves live `frontier_s05` & caches it
    let state = make_public_state(
        HashMap::from([("CARDAPI_URL".into(), cardapi_url)]),
        HashMap::new(),
    );
    let app = build_router(Arc::clone(&state));

    let boot = app
        .clone()
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(boot.status(), StatusCode::OK);
    assert_eq!(body_json(boot).await["uniquesFrontierFormat"], "frontier_s05");

    let ff = app
        .clone()
        .oneshot(
            Request::get("/api/cards/frontier-format")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(ff.status(), StatusCode::OK);
    assert_eq!(body_json(ff).await["frontierFormat"], "frontier_s05");
    assert_eq!(
        cardapi_hits.load(Ordering::SeqCst),
        1,
        "CardApi current-season lookup must be cached across requests"
    );

    // 2. Without CARDAPI_URL and with bare/empty setting -> never emits invalid bare `"frontier"`
    let unconfigured = make_public_state(
        HashMap::new(),
        HashMap::from([("uniques_frontier_format".into(), "frontier".into())]),
    );
    let unconfigured_app = build_router(unconfigured);
    let boot2 = unconfigured_app
        .oneshot(
            Request::get("/api/v1/site/bootstrap")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(boot2.status(), StatusCode::OK);
    assert_eq!(body_json(boot2).await["uniquesFrontierFormat"], "");
}

#[tokio::test]
async fn tournament_detail_rejects_non_numeric_id_and_maps_upstream_400_to_400() {
    let mock_game = Router::new().route(
        "/api/tournaments",
        get(|| async {
            (
                StatusCode::BAD_REQUEST,
                axum::Json(json!({ "error": "Invalid tournamentParentId" })),
            )
        }),
    );
    let game_url = spawn_mock_server(mock_game).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("TOURNAMENTS_API_URL".into(), game_url),
        ]),
        HashMap::new(),
    );
    let (cookie, _csrf) = seed_session(&state, kc_user_session(1, "sub-1", "bob@example.test")).await;
    let app = build_router(state);

    // Non-numeric ID -> 400 Bad Request immediately (never 502)
    let bad_id = app
        .clone()
        .oneshot(
            Request::get("/api/tournaments/detail?id=notanumber")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(bad_id.status(), StatusCode::BAD_REQUEST);

    // Numeric ID where upstream GameApi returns 400 -> mapped cleanly to 400 Bad Request (not 502)
    let upstream_400 = app
        .oneshot(
            Request::get("/api/tournaments/detail?id=99999999999999999999")
                .header(header::COOKIE, &cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(upstream_400.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn deck_image_and_oembed_succeed_when_deckapi_emits_null_format_and_nullable_card_fields() {
    let deck_id = "01960000-0000-7000-8000-000000000077";
    let mock_decks = Router::new().route(
        "/api/decks/{id}",
        get(|Path(id): Path<String>| async move {
            axum::Json(json!({
                "id": id,
                "name": "No-Format Deck",
                "format": null,
                "isPublic": true,
                "user": [],
                "createdAt": "2026-06-01T12:00:00+00:00",
                "updatedAt": null,
                "owner": { "pseudo": "Alice" },
                "stats": {
                    "totalCards": 3,
                    "hero": {
                        "reference": "ALT_CORE_B_AX_01_C",
                        "name": null
                    }
                },
                "cards": [
                    {
                        "cardReference": "ALT_CORE_B_AX_05_C",
                        "quantity": 3,
                        "name": null,
                        "cardTypeReference": null,
                        "mainCost": null,
                        "recallCost": null,
                        "oceanPower": null,
                        "mountainPower": null,
                        "forestPower": null
                    }
                ]
            }))
        }),
    );
    let decks_url = spawn_mock_server(mock_decks).await;

    let state = make_public_state(
        HashMap::from([("DECKS_API_URL".into(), decks_url)]),
        HashMap::new(),
    );
    let app = build_router(state);

    // 1. GET /api/cards/deck-oembed preserves author_name when format is null
    let oembed_resp = app
        .clone()
        .oneshot(
            Request::get(format!("/api/cards/deck-oembed?id={deck_id}&lang=en"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(oembed_resp.status(), StatusCode::OK);
    let oembed = body_json(oembed_resp).await;
    assert_eq!(oembed["title"], "No-Format Deck");
    assert_eq!(oembed["author_name"], "by Alice");

    // 2. GET /api/cards/deck-image returns 200 JPEG (never 500)
    let img_resp = app
        .oneshot(
            Request::get(format!("/api/cards/deck-image?id={deck_id}&lang=en"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(img_resp.status(), StatusCode::OK);
    assert_eq!(
        img_resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("image/jpeg")
    );
    let jpeg = body_bytes(img_resp).await;
    assert!(
        jpeg.len() > 3 && jpeg[0] == 0xFF && jpeg[1] == 0xD8 && jpeg[2] == 0xFF,
        "expected valid JPEG bytes, got {} bytes",
        jpeg.len()
    );
}

#[tokio::test]
async fn ownership_search_ordering_is_deterministic_across_pages_and_empty_past_last_page() {
    // SearchApi returns requested Uniques in reverse order to verify BFF sorts deterministically.
    let mock_search = Router::new().route(
        "/api/v2/search",
        post(|Form(form): Form<FormPairs>| async move {
            let mut refs: Vec<String> = form
                .into_iter()
                .filter_map(|(k, v)| (k == "ref[]").then_some(v))
                .collect();
            refs.reverse();
            let cards: Vec<Value> = refs
                .into_iter()
                .map(|r| {
                    json!({
                        "reference": r,
                        "name": { "en_US": "Owned Unique" },
                        "faction": { "code": "AX", "name": "Axiom" },
                        "set": { "reference": "CORE", "name": "Core" },
                        "cardType": { "reference": "CHARACTER" },
                        "mainCost": 2,
                    })
                })
                .collect();
            axum::Json(json!({ "iter": { "total": cards.len() }, "cards": cards }))
        }),
    );
    let search_url = spawn_mock_server(mock_search).await;

    // Ownership API alternates non-unique order between requests to prove BFF stabilizes pagination.
    let call_num = Arc::new(AtomicUsize::new(0));
    let cn = Arc::clone(&call_num);
    let mock_ownership = Router::new().route(
        "/api/collection",
        get(move |uri: axum::http::Uri| {
            let cn = Arc::clone(&cn);
            async move {
                let q = uri.query().unwrap_or("");
                let is_unfiltered = !q.contains("faction") && !q.contains("rarity");
                if is_unfiltered {
                    axum::Json(json!([
                        { "cardReference": "ALT_CORE_B_AX_09_U_30", "quantity": 1, "isUnique": true },
                        { "cardReference": "ALT_CORE_B_AX_09_U_10", "quantity": 1, "isUnique": true },
                        { "cardReference": "ALT_CORE_B_AX_09_U_20", "quantity": 1, "isUnique": true }
                    ]))
                } else {
                    let n = cn.fetch_add(1, Ordering::SeqCst);
                    let mut commons = vec![
                        json!({ "cardReference": "ALT_CORE_B_AX_02_C", "quantity": 2, "faction": "AX", "rarity": "COMMON" }),
                        json!({ "cardReference": "ALT_CORE_B_AX_01_C", "quantity": 3, "faction": "AX", "rarity": "COMMON" }),
                    ];
                    if n % 2 == 1 {
                        commons.reverse();
                    }
                    axum::Json(Value::Array(commons))
                }
            }
        }),
    );
    let ownership_url = spawn_mock_server(mock_ownership).await;

    let state = make_public_state(
        HashMap::from([
            ("KC_URL".into(), "https://auth.example.test".into()),
            ("KC_REALM".into(), "players".into()),
            ("KC_CLIENT_ID".into(), "main-site".into()),
            ("OWNERSHIP_API_URL".into(), ownership_url),
            ("UNIQUES_API_URL".into(), search_url),
        ]),
        HashMap::new(),
    );
    let (cookie, _) = seed_session(
        &state,
        kc_user_session(21, "sub-owner-page", "owner-page@example.com"),
    )
    .await;
    let app = build_router(state);

    let expected_all = vec![
        "ALT_CORE_B_AX_01_C",
        "ALT_CORE_B_AX_02_C",
        "ALT_CORE_B_AX_09_U_10",
        "ALT_CORE_B_AX_09_U_20",
        "ALT_CORE_B_AX_09_U_30",
    ];

    // Paginate through all 3 pages twice and verify identical, duplicate-free, sorted slices.
    for _ in 0..2 {
        let mut collected = Vec::new();
        for page in 1..=3 {
            let resp = app
                .clone()
                .oneshot(
                    Request::get(format!(
                        "/api/cards/ownership-search?faction[]=AX&page={page}&itemsPerPage=2&locale=en"
                    ))
                    .header(header::COOKIE, &cookie)
                    .body(Body::empty())
                    .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::OK);
            let body = body_json(resp).await;
            assert_eq!(body["totalItems"], 5);
            assert_eq!(body["lastPage"], 3);
            for item in body["member"].as_array().unwrap() {
                collected.push(item["reference"].as_str().unwrap().to_string());
            }
        }
        assert_eq!(collected, expected_all);
    }

    // Requesting past lastPage returns empty member (never repeats page 3)
    let past_end = app
        .oneshot(
            Request::get(
                "/api/cards/ownership-search?faction[]=AX&page=4&itemsPerPage=2&locale=en",
            )
            .header(header::COOKIE, &cookie)
            .body(Body::empty())
            .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(past_end.status(), StatusCode::OK);
    let past_json = body_json(past_end).await;
    assert_eq!(past_json["totalItems"], 5);
    assert_eq!(past_json["lastPage"], 3);
    assert!(past_json["member"].as_array().unwrap().is_empty());
}
