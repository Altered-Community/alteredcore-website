mod common;

use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::State as AxumState;
use axum::http::{HeaderMap, Method, Request, StatusCode, header};
use axum::routing::{get, post};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tokio::sync::Mutex;
use tower::ServiceExt;

use common::{MultipartPart, TestHarness, make_test_png, read_json, spawn_mock_server};

#[tokio::test]
async fn admin_access_password_policy_force_logout_and_features() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // Groups schema
    let schema = h.admin_get("/api/v1/admin/groups/schema").await;
    assert_eq!(schema.status(), StatusCode::OK);
    let sb = read_json(schema).await;
    assert!(sb["coreSections"].as_array().unwrap().len() >= 20);
    assert!(sb["featureGroups"].is_array());
    assert!(sb["grantableCapabilities"].is_object());

    // POST /users password policy: <8 chars rejected
    let short_pw = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/users",
            json!({
                "username": "newadmin",
                "email": "new@example.com",
                "adminUsername": "newadmin",
                "password": "short",
                "passwordConfirm": "short"
            }),
        )
        .await;
    assert_eq!(short_pw.status(), StatusCode::BAD_REQUEST);
    let details = read_json(short_pw).await["details"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    assert!(details.contains("8 characters"));

    // POST /users password policy: >72 UTF-8 bytes rejected (25 x 3-byte '€' = 75 bytes, only 25 chars!)
    let multibyte_over_72 = "€".repeat(25);
    assert_eq!(multibyte_over_72.chars().count(), 25);
    assert_eq!(multibyte_over_72.len(), 75);
    let long_pw = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/users",
            json!({
                "username": "newadmin",
                "email": "new@example.com",
                "adminUsername": "newadmin",
                "password": multibyte_over_72,
                "passwordConfirm": multibyte_over_72
            }),
        )
        .await;
    assert_eq!(long_pw.status(), StatusCode::BAD_REQUEST);
    let details = read_json(long_pw).await["details"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect::<Vec<_>>()
        .join(" ");
    assert!(details.contains("72"));

    // Features list + filter + toggle
    let feats = read_json(h.admin_get("/api/v1/admin/features").await).await;
    let total = feats["totalCount"].as_u64().unwrap();
    assert!(total >= 5);

    let dis = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/events",
            json!({ "active": false }),
        )
        .await;
    assert_eq!(dis.status(), StatusCode::OK);
    assert_eq!(read_json(dis).await["active"], false);

    // Also verify tournaments & deck-vote feature toggles are never shadowed by static GET routes
    for fid in ["tournaments", "deck-vote"] {
        let off = h
            .admin_json_req(
                Method::PUT,
                &format!("/api/v1/admin/features/{fid}"),
                json!({ "active": false }),
            )
            .await;
        assert_eq!(off.status(), StatusCode::OK, "PUT /features/{fid} must work");
        let on = h
            .admin_json_req(
                Method::PUT,
                &format!("/api/v1/admin/features/{fid}"),
                json!({ "active": true }),
            )
            .await;
        assert_eq!(on.status(), StatusCode::OK);
    }

    let inactive_list =
        read_json(h.admin_get("/api/v1/admin/features?status=inactive").await).await;
    assert!(
        inactive_list["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|f| f["id"] == "events")
    );

    let bad_feat = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/does-not-exist",
            json!({ "active": true }),
        )
        .await;
    assert_eq!(bad_feat.status(), StatusCode::NOT_FOUND);

    // Force-logout-all sets kc_force_logout_at and invalidates older sessions
    let fl = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/users/force-logout-all",
            json!({}),
        )
        .await;
    assert_eq!(fl.status(), StatusCode::OK);
    assert_eq!(read_json(fl).await["ok"], true);
    let stored_ts: i64 = h
        .state
        .settings
        .get("kc_force_logout_at", "")
        .await
        .parse()
        .expect("kc_force_logout_at should be a unix timestamp");
    assert!(stored_ts > 1_700_000_000);
}

#[tokio::test]
async fn admin_cards_json_and_uniques_format_with_mock_deckapi() {
    // Mock DeckApi + Formats Manifest server
    let captured_key = Arc::new(Mutex::new(Option::<String>::None));
    let captured_fmt = Arc::new(Mutex::new(Option::<String>::None));
    let ck = Arc::clone(&captured_key);
    let cf = Arc::clone(&captured_fmt);

    let mock_router = Router::new()
        .route(
            "/manifest.json",
            get(|| async {
                axum::Json(json!([
                    { "id": "frontier", "name": "Frontier Default", "version": 1 },
                    { "id": "s2026", "name": "Season 2026", "version": 2 }
                ]))
            }),
        )
        .route(
            "/api/admin/formats/season",
            post(move |headers: HeaderMap, body: axum::Json<Value>| {
                let ck = Arc::clone(&ck);
                let cf = Arc::clone(&cf);
                async move {
                    *ck.lock().await = headers
                        .get("x-api-key")
                        .and_then(|v| v.to_str().ok())
                        .map(str::to_string);
                    *cf.lock().await = body
                        .get("formatId")
                        .and_then(Value::as_str)
                        .map(str::to_string);
                    axum::Json(json!({ "season": "s2026" }))
                }
            }),
        );
    let mock_url = spawn_mock_server(mock_router).await;

    let h = TestHarness::new(
        HashMap::from([
            ("DECKS_API_URL".into(), mock_url.clone()),
            ("DECKS_API_MAINTENANCE_KEY".into(), "maint-secret-123".into()),
            (
                "FORMATS_MANIFEST_URL".into(),
                format!("{mock_url}/manifest.json"),
            ),
        ]),
        HashMap::new(),
    )
    .await;

    // Cards JSON allowlist & object-only enforcement
    let bad_file = h
        .admin_get("/api/v1/admin/features/cards/json?file=../secret.json")
        .await;
    assert_eq!(bad_file.status(), StatusCode::BAD_REQUEST);

    let bad_arr = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/cards/json",
            json!({ "file": "altered.json", "content": "[1, 2, 3]" }),
        )
        .await;
    assert_eq!(bad_arr.status(), StatusCode::BAD_REQUEST);

    let ok_json = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/cards/json",
            json!({ "file": "altered.json", "content": "{\"sets\":{\"CORE\":\"Core\"}}" }),
        )
        .await;
    assert_eq!(ok_json.status(), StatusCode::OK);
    let read_back = read_json(
        h.admin_get("/api/v1/admin/features/cards/json?file=altered.json")
            .await,
    )
    .await;
    assert_eq!(read_back["selectedFile"], "altered.json");
    assert!(read_back["content"].as_str().unwrap().contains("\"CORE\""));

    // Uniques format GET fetches manifest + PUT saves & relays to DeckApi
    let uf_get = read_json(
        h.admin_get("/api/v1/admin/features/cards/uniques-format")
            .await,
    )
    .await;
    assert_eq!(uf_get["current"], "frontier");
    assert_eq!(uf_get["inManifest"], true);
    assert_eq!(uf_get["deckApiMaintenanceConfigured"], true);

    let uf_bad = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/cards/uniques-format",
            json!({ "formatId": "bad/format!" }),
        )
        .await;
    assert_eq!(uf_bad.status(), StatusCode::BAD_REQUEST);

    let uf_save = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/cards/uniques-format",
            json!({ "formatId": "s2026" }),
        )
        .await;
    assert_eq!(uf_save.status(), StatusCode::OK);
    let uf_body = read_json(uf_save).await;
    assert_eq!(uf_body["formatId"], "s2026");
    assert_eq!(uf_body["deckApi"]["ok"], true);
    assert_eq!(uf_body["deckApi"]["season"], "s2026");
    assert_eq!(
        captured_key.lock().await.as_deref(),
        Some("maint-secret-123")
    );
    assert_eq!(captured_fmt.lock().await.as_deref(), Some("s2026"));

    // When CARDAPI_URL is set -> 409 cardapi_drives_frontier
    let h_cardapi = TestHarness::new(
        HashMap::from([("CARDAPI_URL".into(), "https://cards.example.test".into())]),
        HashMap::new(),
    )
    .await;
    let locked = h_cardapi
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/cards/uniques-format",
            json!({ "formatId": "s2026" }),
        )
        .await;
    assert_eq!(locked.status(), StatusCode::CONFLICT);
    assert_eq!(read_json(locked).await["code"], "cardapi_drives_frontier");
}

#[tokio::test]
async fn admin_events_bga_frontier_and_brands() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // API key save + control-char reject + clear
    let bad_key = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/events/api-key",
            json!({ "apiKey": "abc\r\nInjected: 1" }),
        )
        .await;
    assert_eq!(bad_key.status(), StatusCode::BAD_REQUEST);

    let save_key = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/events/api-key",
            json!({ "apiKey": "att-live-secret" }),
        )
        .await;
    assert_eq!(save_key.status(), StatusCode::OK);
    assert_eq!(read_json(save_key).await["apiKeyConfigured"], true);

    let clr_key = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/events/api-key",
            json!({ "clear": true }),
        )
        .await;
    assert_eq!(clr_key.status(), StatusCode::OK);
    assert_eq!(read_json(clr_key).await["apiKeyConfigured"], false);

    // BGA JSON upload + download + manual add + duplicate 409
    let bga_sample = json!({
        "scraped_at": "2026-05-01",
        "datetime_timezone": "Europe/Paris",
        "game": "Altered",
        "total": 1,
        "tournaments": [{
            "id": "10001",
            "name": "Spring Cup",
            "series": "AWL",
            "status": "future",
            "start_datetime": "2026-06-15T18:00",
            "tournament_format": "Swiss",
            "deck_format": "Standard",
            "game_mode": "Bo1",
            "game_pace": "Turn-Based",
            "url": "https://boardgamearena.com/tournament?id=10001"
        }]
    });
    let up_bga = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/features/events/bga/upload",
            vec![MultipartPart::file(
                "file",
                "bga.json",
                "application/json",
                serde_json::to_vec(&bga_sample).unwrap(),
            )],
        )
        .await;
    assert_eq!(up_bga.status(), StatusCode::OK);
    assert_eq!(read_json(up_bga).await["count"], 1);

    let dl = h
        .admin_get("/api/v1/admin/features/events/bga/download")
        .await;
    assert_eq!(dl.status(), StatusCode::OK);
    assert!(
        dl.headers()
            .get(header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .contains("bga-tournaments.json")
    );

    let add_payload = json!({
        "id": "10002",
        "name": "Summer Cup",
        "series": "AWL",
        "startDate": "2026-07-01",
        "startTime": "20:00",
        "tournamentFormat": "Swiss",
        "deckFormat": "Standard",
        "gameMode": "Bo3",
        "gamePace": "Real-Time",
        "allowUndo": "true",
        "playersMax": 64,
        "url": "https://boardgamearena.com/tournament?id=10002"
    });
    let add_ok = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/features/events/bga/tournaments",
            add_payload.clone(),
        )
        .await;
    assert_eq!(add_ok.status(), StatusCode::CREATED);
    assert_eq!(read_json(add_ok).await["count"], 2);

    let add_dup = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/features/events/bga/tournaments",
            add_payload,
        )
        .await;
    assert_eq!(add_dup.status(), StatusCode::CONFLICT);
    assert_eq!(read_json(add_dup).await["code"], "duplicate_id");

    // Frontier seasons CRUD
    let fs_new = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/features/events/frontier-seasons",
            json!({
                "name": "Frontier S1",
                "startDate": "2026-01-01",
                "endDate": "2026-06-30",
                "color": "#10b981"
            }),
        )
        .await;
    assert_eq!(fs_new.status(), StatusCode::CREATED);
    let season_id = read_json(fs_new).await["season"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let fs_upd = h
        .admin_json_req(
            Method::PUT,
            &format!("/api/v1/admin/features/events/frontier-seasons/{season_id}"),
            json!({
                "name": "Frontier S1 Updated",
                "startDate": "2026-01-01",
                "endDate": "2026-07-31",
                "color": "#3b82f6"
            }),
        )
        .await;
    assert_eq!(fs_upd.status(), StatusCode::OK);
    assert_eq!(
        read_json(fs_upd).await["season"]["name"],
        "Frontier S1 Updated"
    );

    let fs_del = h
        .admin_delete(&format!(
            "/api/v1/admin/features/events/frontier-seasons/{season_id}"
        ))
        .await;
    assert_eq!(fs_del.status(), StatusCode::OK);

    // Frontier logo upload + delete
    let png = make_test_png(24, 24);
    let fl_up = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/features/events/frontier-logo",
            vec![MultipartPart::file("file", "f.png", "image/png", png.clone())],
        )
        .await;
    assert_eq!(fl_up.status(), StatusCode::OK);
    assert_eq!(read_json(fl_up).await["frontierLogoCustom"], true);

    let fl_del = h
        .admin_delete("/api/v1/admin/features/events/frontier-logo")
        .await;
    assert_eq!(fl_del.status(), StatusCode::OK);
    assert_eq!(read_json(fl_del).await["frontierLogoCustom"], false);

    // Event brands multipart CRUD (requires logo on create, preserves logo on update)
    let br_no_file = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/features/events/brands",
            vec![
                MultipartPart::text("name", "AWL"),
                MultipartPart::text("matchSeries", "AWL"),
            ],
        )
        .await;
    assert_eq!(br_no_file.status(), StatusCode::BAD_REQUEST);

    let br_create = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/features/events/brands",
            vec![
                MultipartPart::text("name", "AWL"),
                MultipartPart::text("matchSeries", "AWL"),
                MultipartPart::text("source", "bga"),
                MultipartPart::file("file", "awl.png", "image/png", png),
            ],
        )
        .await;
    assert_eq!(br_create.status(), StatusCode::CREATED);
    let br_body = read_json(br_create).await;
    let brand_id = br_body["brand"]["id"].as_str().unwrap().to_string();
    let orig_logo = br_body["brand"]["logoUrl"].as_str().unwrap().to_string();
    assert!(!orig_logo.is_empty());

    // Update without uploading a new file -> preserves existing logo!
    let br_upd = h
        .admin_multipart(
            Method::PUT,
            &format!("/api/v1/admin/features/events/brands/{brand_id}"),
            vec![
                MultipartPart::text("name", "AWL Pro"),
                MultipartPart::text("matchSeries", "AWL"),
                MultipartPart::text("source", "bga"),
            ],
        )
        .await;
    assert_eq!(br_upd.status(), StatusCode::OK);
    let upd_body = read_json(br_upd).await;
    assert_eq!(upd_body["brand"]["name"], "AWL Pro");
    assert_eq!(upd_body["brand"]["logoUrl"], orig_logo);

    let br_del = h
        .admin_delete(&format!("/api/v1/admin/features/events/brands/{brand_id}"))
        .await;
    assert_eq!(br_del.status(), StatusCode::OK);
}

#[tokio::test]
async fn admin_tournaments_deck_vote_and_translate_proxies() {
    // Local mock GameApi + LibreTranslate
    let adj_posted = Arc::new(Mutex::new(Option::<Value>::None));
    let ap = Arc::clone(&adj_posted);
    let mock_router = Router::new()
        .route(
            "/api/tournaments/modes",
            get(|| async { axum::Json(json!({ "modes": ["FRONTIER", "STANDARD"] })) }),
        )
        .route(
            "/api/tournaments",
            get(|| async {
                axum::Json(json!({
                    "tournaments": [{
                        "tournamentParentId": "t_01",
                        "tournamentParentName": "Paris Open",
                        "mode": "FRONTIER",
                        "totalGames": 48,
                        "lastGameAt": "2026-05-01T18:00:00Z"
                    }],
                    "totalCount": 1
                }))
            }),
        )
        .route(
            "/api/tournaments/t_01/players",
            get(|| async {
                axum::Json(json!({
                    "players": [{
                        "bgaUserId": "u42",
                        "bgaName": "Alice",
                        "wins": 5,
                        "losses": 1,
                        "decks": [{ "games": 6 }]
                    }]
                }))
            }),
        )
        .route(
            "/api/tournaments/t_01/players/u42/adjustment",
            post(
                |AxumState(ap): AxumState<Arc<Mutex<Option<Value>>>>,
                 headers: HeaderMap,
                 body: axum::Json<Value>| async move {
                    assert_eq!(
                        headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()),
                        Some("Bearer gameapi-key-99")
                    );
                    *ap.lock().await = Some(body.0);
                    axum::Json(json!({ "ok": true }))
                },
            ),
        )
        .route(
            "/translate",
            post(|body: axum::Json<Value>| async move {
                let q = body["q"].as_str().unwrap_or("");
                axum::Json(json!({ "translatedText": format!("[FR]{q}") }))
            }),
        )
        .with_state(ap);
    let mock_url = spawn_mock_server(mock_router).await;

    // 1. Tournament settings validation (when NOT env-locked)
    let h_open = TestHarness::new(HashMap::new(), HashMap::new()).await;
    let http_reject = h_open
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/tournaments/settings",
            json!({ "apiUrl": "http://gameapi.example.com" }),
        )
        .await;
    assert_eq!(http_reject.status(), StatusCode::BAD_REQUEST);

    let ssrf_reject = h_open
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/tournaments/settings",
            json!({ "apiUrl": "https://127.0.0.1/api" }),
        )
        .await;
    assert_eq!(ssrf_reject.status(), StatusCode::BAD_REQUEST);

    let ctrl_key_reject = h_open
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/tournaments/settings",
            json!({ "apiKey": "bad\nkey" }),
        )
        .await;
    assert_eq!(ctrl_key_reject.status(), StatusCode::BAD_REQUEST);

    // Translate unconfigured -> 503 translate_disabled
    let tr_off = h_open
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/translate",
            json!({ "content": "<p>Hello</p>", "source": "en", "target": "fr" }),
        )
        .await;
    assert_eq!(tr_off.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(read_json(tr_off).await["code"], "translate_disabled");

    // 2. Live proxy with env-configured GameApi + LibreTranslate
    let h = TestHarness::new(
        HashMap::from([
            ("TOURNAMENTS_API_URL".into(), mock_url.clone()),
            ("TOURNAMENTS_API_KEY".into(), "gameapi-key-99".into()),
            ("TRANSLATE_URL".into(), mock_url.clone()),
        ]),
        HashMap::new(),
    )
    .await;

    let t_list = read_json(
        h.admin_get("/api/v1/admin/features/tournaments?mode=FRONTIER")
            .await,
    )
    .await;
    assert_eq!(t_list["totalCount"], 1);
    assert_eq!(t_list["items"][0]["tournamentName"], "Paris Open");
    assert_eq!(t_list["items"][0]["mode"]["label"], "Frontier");

    let rank = read_json(
        h.admin_get("/api/v1/admin/features/tournaments/t_01/ranking")
            .await,
    )
    .await;
    assert_eq!(rank["tournamentId"], "t_01");
    assert_eq!(rank["tournamentName"], "Paris Open");

    let adj = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/features/tournaments/t_01/ranking/adjustments",
            json!({
                "bgaUserId": "u42",
                "winsAdjustment": 1,
                "lossesAdjustment": 0,
                "adjustmentNote": "Judge bonus"
            }),
        )
        .await;
    assert_eq!(adj.status(), StatusCode::OK);
    assert_eq!(
        adj_posted.lock().await.as_ref().unwrap()["winsAdjustment"],
        1
    );

    // Translate validation + success
    let tr_same = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/translate",
            json!({ "content": "Hello", "source": "en", "target": "en" }),
        )
        .await;
    assert_eq!(tr_same.status(), StatusCode::BAD_REQUEST);

    let tr_ok = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/translate",
            json!({ "content": "<p>Hello</p>", "source": "en", "target": "fr" }),
        )
        .await;
    assert_eq!(tr_ok.status(), StatusCode::OK);
    assert_eq!(read_json(tr_ok).await["translated"], "[FR]<p>Hello</p>");

    // Deck Vote window validation & Europe/Paris state calculation
    let dv_bad_fmt = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/deck-vote/window",
            json!({ "opensAt": "2026-05-01 10:00", "closesAt": "" }),
        )
        .await;
    assert_eq!(dv_bad_fmt.status(), StatusCode::BAD_REQUEST);

    let dv_inverted = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/deck-vote/window",
            json!({ "opensAt": "2099-06-01T12:00", "closesAt": "2099-05-01T12:00" }),
        )
        .await;
    assert_eq!(dv_inverted.status(), StatusCode::BAD_REQUEST);

    let dv_future = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/deck-vote/window",
            json!({ "opensAt": "2099-06-01T12:00", "closesAt": "2099-06-10T12:00" }),
        )
        .await;
    assert_eq!(dv_future.status(), StatusCode::OK);
    let dv_body = read_json(dv_future).await;
    assert_eq!(dv_body["state"], "before");
    assert_eq!(dv_body["opensAt"], "2099-06-01T12:00");
    assert_eq!(dv_body["closesAt"], "2099-06-10T12:00");

    let dv_open = h
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/deck-vote/window",
            json!({ "opensAt": "2020-01-01T00:00", "closesAt": "2099-12-31T23:59" }),
        )
        .await;
    assert_eq!(dv_open.status(), StatusCode::OK);
    assert_eq!(read_json(dv_open).await["state"], "open");
}

#[tokio::test]
async fn events_state_resolves_frontier_logo_file_and_brand_filenames() {
    let settings = HashMap::from([
        ("re_frontier_logo_file".into(), "frontier_test123.png".into()),
        (
            "re_event_brands".into(),
            r#"[{"id":"b1","name":"Test Brand","match_name":"test","match_series":"","source":"all","show_every_weekday":0,"logo_file":"brand_b1_abc.webp"}]"#.into(),
        ),
    ]);
    let h = TestHarness::new(HashMap::new(), settings).await;
    let resp = h
        .app
        .clone()
        .oneshot(Request::get("/api/events/state").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(
        json["frontierLogoUrl"].as_str(),
        Some("/uploads/p_reunion-events/brands/frontier_test123.png")
    );
    assert_eq!(
        json["eventBrands"][0]["logo_url"].as_str(),
        Some("/uploads/p_reunion-events/brands/brand_b1_abc.webp")
    );

    // Legacy fallback: `re_frontier_logo` resolves bare filenames when `re_frontier_logo_file` is absent.
    let legacy_settings = HashMap::from([("re_frontier_logo".into(), "legacy_frontier.png".into())]);
    let legacy_h = TestHarness::new(HashMap::new(), legacy_settings).await;
    let legacy_resp = legacy_h
        .app
        .clone()
        .oneshot(Request::get("/api/events/state").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(legacy_resp.status(), StatusCode::OK);
    let legacy_bytes = legacy_resp.into_body().collect().await.unwrap().to_bytes();
    let legacy_json: Value = serde_json::from_slice(&legacy_bytes).unwrap();
    assert_eq!(
        legacy_json["frontierLogoUrl"].as_str(),
        Some("/uploads/p_reunion-events/brands/legacy_frontier.png")
    );
}

#[tokio::test]
async fn admin_bff_sanitizes_internal_container_urls_and_upstream_errors() {
    // Bind and drop an ephemeral loopback port so connections fail immediately with connection refused.
    let closed_port = {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        listener.local_addr().unwrap().port()
    };
    let unreachable_url = format!("http://127.0.0.1:{closed_port}");

    // 1. Uniques format redacts internal S3 manifestUrl & sanitizes DeckApi transport errors
    let h_internal = TestHarness::new(
        HashMap::from([
            (
                "FORMATS_MANIFEST_URL".into(),
                "http://altered-s3:8333/altered-reunion-formats/manifest.json".into(),
            ),
            ("DECKS_API_URL".into(), unreachable_url.clone()),
            ("DECKS_API_MAINTENANCE_KEY".into(), "maint-secret".into()),
            ("TOURNAMENTS_API_URL".into(), "http://altered-gameapi:8080".into()),
            ("TOURNAMENTS_API_KEY".into(), "gameapi-secret".into()),
            ("TRANSLATE_URL".into(), unreachable_url.clone()),
        ]),
        HashMap::new(),
    )
    .await;

    let uf_get = read_json(
        h_internal
            .admin_get("/api/v1/admin/features/cards/uniques-format")
            .await,
    )
    .await;
    assert!(
        uf_get["manifestUrl"].is_null(),
        "internal S3 manifest URL must not be leaked: {uf_get}"
    );
    assert!(
        !uf_get.to_string().contains("altered-s3"),
        "response must not mention internal container host: {uf_get}"
    );

    let uf_save = h_internal
        .admin_json_req(
            Method::PUT,
            "/api/v1/admin/features/cards/uniques-format",
            json!({ "formatId": "s2026" }),
        )
        .await;
    assert_eq!(uf_save.status(), StatusCode::OK);
    let uf_save_json = read_json(uf_save).await;
    assert_eq!(uf_save_json["deckApi"]["ok"], false);
    assert_eq!(uf_save_json["deckApi"]["error"], "Unable to reach DeckApi.");
    assert!(
        !uf_save_json.to_string().contains(&closed_port.to_string()),
        "deckApi.error must not leak internal host/port: {uf_save_json}"
    );

    // 2. Tournament settings hides env-managed TOURNAMENTS_API_URL (never leaks altered-gameapi)
    let tr_settings = read_json(
        h_internal
            .admin_get("/api/v1/admin/features/tournaments/settings")
            .await,
    )
    .await;
    assert_eq!(tr_settings["apiUrl"], "");
    assert_eq!(tr_settings["apiUrlManagedByConfig"], true);
    assert!(
        !tr_settings.to_string().contains("altered-gameapi"),
        "tournament settings must not leak internal TOURNAMENTS_API_URL: {tr_settings}"
    );

    // 3. LibreTranslate transport error does not leak internal URL
    let tr_fail = h_internal
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/translate",
            json!({ "content": "<p>Hello</p>", "source": "en", "target": "fr" }),
        )
        .await;
    assert_eq!(tr_fail.status(), StatusCode::BAD_GATEWAY);
    let tr_fail_json = read_json(tr_fail).await;
    assert!(
        !tr_fail_json.to_string().contains(&closed_port.to_string()),
        "translate error must not leak internal URL: {tr_fail_json}"
    );

    // 4. Explicit FORMATS_MANIFEST_PUBLIC_URL override is returned to the admin UI
    let h_public = TestHarness::new(
        HashMap::from([
            (
                "FORMATS_MANIFEST_URL".into(),
                "http://altered-s3:8333/altered-reunion-formats/manifest.json".into(),
            ),
            (
                "FORMATS_MANIFEST_PUBLIC_URL".into(),
                "https://formats.altered.local.gd/manifest.json".into(),
            ),
        ]),
        HashMap::new(),
    )
    .await;
    let uf_pub = read_json(
        h_public
            .admin_get("/api/v1/admin/features/cards/uniques-format")
            .await,
    )
    .await;
    assert_eq!(
        uf_pub["manifestUrl"],
        "https://formats.altered.local.gd/manifest.json"
    );

    // 5. Card Referential JSON proxy, multipart upload, & source-art sanitize reqwest::Error
    let mut cardapi_env = HashMap::from(common::keycloak_env());
    cardapi_env.insert("CARDAPI_URL".into(), unreachable_url.clone());
    let mut h_cardapi = TestHarness::new(cardapi_env, HashMap::new()).await;
    (h_cardapi.session_cookie, h_cardapi.csrf_token) =
        common::seed_session(&h_cardapi.state, common::card_admin_session(&["cards-edit"])).await;

    let proxy_resp = h_cardapi
        .admin_get("/api/card-referential/cardapi?path=/api/families")
        .await;
    assert_eq!(proxy_resp.status(), StatusCode::BAD_GATEWAY);
    let proxy_json = read_json(proxy_resp).await;
    assert_eq!(proxy_json["error"], "cardapi_unreachable");
    assert_eq!(proxy_json["detail"], "Unable to reach CardApi");
    assert!(
        !proxy_json.to_string().contains(&closed_port.to_string()),
        "card-referential proxy must not leak internal URL: {proxy_json}"
    );

    let source_art_resp = h_cardapi
        .admin_get("/api/card-referential/source-art?reference=ALT_CORE_B_AX_01_C")
        .await;
    assert_eq!(source_art_resp.status(), StatusCode::BAD_GATEWAY);
    let source_art_json = read_json(source_art_resp).await;
    assert_eq!(source_art_json["error"], "cardapi_unreachable");
    assert_eq!(source_art_json["detail"], "Unable to reach CardApi");
    assert!(
        !source_art_json.to_string().contains(&closed_port.to_string()),
        "source-art error must not leak internal URL: {source_art_json}"
    );

    // Multipart upload path (`send_cardapi_multipart`) also sanitizes reqwest::Error
    let boundary = "----ACTestBoundary7MA4YWxkTrZu0gW";
    let svg_body = format!(
        "--{boundary}\r\n\
         Content-Disposition: form-data; name=\"reference\"\r\n\r\n\
         CORE\r\n\
         --{boundary}\r\n\
         Content-Disposition: form-data; name=\"file\"; filename=\"logo.svg\"\r\n\
         Content-Type: image/svg+xml\r\n\r\n\
         <svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"></svg>\r\n\
         --{boundary}--\r\n"
    );
    let upload_resp = h_cardapi
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/card-referential/upload-logo?reference=CORE")
                .header(header::COOKIE, &h_cardapi.session_cookie)
                .header("x-csrf-token", &h_cardapi.csrf_token)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(svg_body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(upload_resp.status(), StatusCode::BAD_GATEWAY);
    let upload_json = read_json(upload_resp).await;
    assert_eq!(upload_json["error"], "cardapi_unreachable");
    assert_eq!(upload_json["detail"], "Unable to reach CardApi");
    assert!(
        !upload_json.to_string().contains(&closed_port.to_string()),
        "multipart error must not leak internal URL: {upload_json}"
    );
}
