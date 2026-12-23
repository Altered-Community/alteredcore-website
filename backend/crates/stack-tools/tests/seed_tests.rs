use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{Value, json};
use tokio::net::TcpListener;

use stack_tools::{
    NavMenuChild, SEED_LOGO_PATH, SEED_SITE_NAME, SEED_VERSION, SeedDecksConfig, StackToolsError,
    default_seed_menu, is_external_url, load_community_decks, run_seed_decks_with_decks,
};

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("crates dir")
        .parent()
        .expect("backend dir")
        .parent()
        .expect("alteredcore-website dir")
        .to_path_buf()
}

#[test]
fn seed_menu_matches_php_seed_version_5_contract() {
    assert_eq!(SEED_VERSION, "5");
    assert_eq!(SEED_SITE_NAME, "Altered Re:Union");
    assert_eq!(SEED_LOGO_PATH, "docker/stack/reunion-logo.png");

    let menu = default_seed_menu();
    assert_eq!(menu.len(), 6);
    let top_en: Vec<&str> = menu.iter().map(|m| m.label_en).collect();
    let top_fr: Vec<&str> = menu.iter().map(|m| m.label_fr).collect();
    assert_eq!(
        top_en,
        vec![
            "Cards",
            "Decks",
            "Events",
            "Play",
            "News",
            "Community & Help",
        ]
    );
    assert_eq!(
        top_fr,
        vec![
            "Cartes",
            "Decks",
            "Évènements",
            "Jouer",
            "Actualités",
            "Communauté & Aide",
        ]
    );

    assert!(!is_external_url(menu[0].url));
    assert!(is_external_url(menu[3].url));
    assert!(is_external_url(menu[5].url));

    // Exact section + link child counts from docker/stack/seed.php
    let child_counts: Vec<usize> = menu.iter().map(|m| m.children.len()).collect();
    assert_eq!(child_counts, vec![9, 4, 0, 6, 0, 13]);

    let mut sections = 0usize;
    let mut links = 0usize;
    for top in &menu {
        for child in &top.children {
            match child {
                NavMenuChild::Section { label_en, label_fr } => {
                    assert!(!label_en.is_empty());
                    assert!(!label_fr.is_empty());
                    sections += 1;
                }
                NavMenuChild::Link {
                    label_en,
                    label_fr,
                    url,
                    icon,
                    description_en,
                    description_fr,
                } => {
                    assert!(!label_en.is_empty());
                    assert!(!label_fr.is_empty());
                    assert!(!url.is_empty());
                    assert!(!icon.is_empty());
                    assert!(!description_en.is_empty());
                    assert!(!description_fr.is_empty());
                    links += 1;
                }
                NavMenuChild::Separator => {}
            }
        }
    }
    assert_eq!(sections, 10);
    assert_eq!(links, 22);
}

#[test]
fn real_community_decks_json_loads_cleanly() {
    let path = repo_root().join("docker/stack/community-decks.json");
    if !path.is_file() {
        return;
    }
    let decks = load_community_decks(&path).unwrap();
    assert!(!decks.is_empty());
    for deck in &decks {
        assert!(deck.get("name").and_then(Value::as_str).is_some());
        assert!(deck.get("deckCards").and_then(Value::as_array).is_some());
    }
}

#[derive(Default)]
struct MockDecksState {
    token_status: u16,
    token_body: String,
    last_token_form: Option<String>,
    token_forms: Vec<String>,
    reject_non_openid_scope: bool,
    existing_decks: Vec<Value>,
    posted_decks: Vec<Value>,
    fail_deck_name: Option<String>,
}

async fn spawn_mock_keycloak_and_decks(state: Arc<Mutex<MockDecksState>>) -> String {
    let app = Router::new()
        .route(
            "/realms/players/protocol/openid-connect/token",
            post(|State(st): State<Arc<Mutex<MockDecksState>>>, body: String| async move {
                let mut guard = st.lock().unwrap();
                guard.token_forms.push(body.clone());
                guard.last_token_form = Some(body.clone());
                if guard.reject_non_openid_scope
                    && !body.contains("scope=openid&")
                    && !body.ends_with("scope=openid")
                {
                    return (
                        StatusCode::BAD_REQUEST,
                        r#"{"error":"invalid_scope"}"#.to_string(),
                    );
                }
                let status = StatusCode::from_u16(guard.token_status).unwrap_or(StatusCode::OK);
                (status, guard.token_body.clone())
            }),
        )
        .route(
            "/api/decks",
            get(|State(st): State<Arc<Mutex<MockDecksState>>>, headers: HeaderMap| async move {
                assert_eq!(
                    headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok()),
                    Some("Bearer mock-bob-token")
                );
                let guard = st.lock().unwrap();
                Json(json!({ "member": guard.existing_decks }))
            })
            .post(|State(st): State<Arc<Mutex<MockDecksState>>>, headers: HeaderMap, Json(payload): Json<Value>| async move {
                assert_eq!(
                    headers
                        .get("authorization")
                        .and_then(|v| v.to_str().ok()),
                    Some("Bearer mock-bob-token")
                );
                let mut guard = st.lock().unwrap();
                let name = payload.get("name").and_then(Value::as_str).unwrap_or("");
                if guard.fail_deck_name.as_deref() == Some(name) {
                    return (StatusCode::BAD_REQUEST, "invalid deck".to_string());
                }
                guard.posted_decks.push(payload.clone());
                guard.existing_decks.push(payload);
                (StatusCode::CREATED, r#"{"id":"created"}"#.to_string())
            }),
        )
        .with_state(state);

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    format!("http://{addr}")
}

#[tokio::test]
async fn seed_decks_creates_public_decks_and_is_idempotent() {
    let state = Arc::new(Mutex::new(MockDecksState {
        token_status: 200,
        token_body: r#"{"access_token":"mock-bob-token"}"#.to_string(),
        ..Default::default()
    }));
    let base = spawn_mock_keycloak_and_decks(Arc::clone(&state)).await;

    let cfg = SeedDecksConfig::new(
        &base,
        "players",
        "main-site",
        "test-secret",
        &base,
        "unused.json",
    );
    let decks = vec![
        json!({"name": "Axiom Starter", "format": "standard", "deckCards": []}),
        json!({"name": "Bravos Aggro", "format": "standard", "deckCards": []}),
    ];

    // 1st run: creates both decks with `isPublic: true`.
    let report = run_seed_decks_with_decks(&cfg, &decks).await.unwrap();
    assert!(!report.skipped);
    assert_eq!(report.created, 2);
    assert!(report.failed.is_empty());

    {
        let guard = state.lock().unwrap();
        let form = guard.last_token_form.as_deref().unwrap();
        assert!(form.contains("grant_type=password"));
        assert!(form.contains("client_id=main-site"));
        assert!(form.contains("client_secret=test-secret"));
        assert!(form.contains("username=bob"));
        assert!(form.contains("password=TestPassword1234"));
        assert_eq!(guard.posted_decks.len(), 2);
        for d in &guard.posted_decks {
            assert_eq!(d.get("isPublic"), Some(&Value::Bool(true)));
        }
    }

    // 2nd run: `bob` already has decks -> skipped cleanly without additional POSTs.
    let report2 = run_seed_decks_with_decks(&cfg, &decks).await.unwrap();
    assert!(report2.skipped);
    assert_eq!(report2.existing_count, 2);
    assert_eq!(report2.created, 0);
    assert_eq!(state.lock().unwrap().posted_decks.len(), 2);
}

#[tokio::test]
async fn seed_decks_records_partial_failures_and_handles_token_errors() {
    let state = Arc::new(Mutex::new(MockDecksState {
        token_status: 200,
        token_body: r#"{"access_token":"mock-bob-token"}"#.to_string(),
        fail_deck_name: Some("Bad Deck".to_string()),
        ..Default::default()
    }));
    let base = spawn_mock_keycloak_and_decks(Arc::clone(&state)).await;
    let cfg = SeedDecksConfig::new(&base, "players", "main-site", "s", &base, "unused.json");
    let decks = vec![
        json!({"name": "Bad Deck", "deckCards": []}),
        json!({"name": "Good Deck", "deckCards": []}),
    ];

    let report = run_seed_decks_with_decks(&cfg, &decks).await.unwrap();
    assert_eq!(report.created, 1);
    assert_eq!(report.failed.len(), 1);
    assert_eq!(report.failed[0].name, "Bad Deck");
    assert_eq!(report.failed[0].status, 400);

    // Token endpoint error returns KeycloakTokenFailed.
    {
        let mut guard = state.lock().unwrap();
        guard.token_status = 401;
        guard.token_body = r#"{"error":"invalid_grant"}"#.to_string();
    }
    let err = run_seed_decks_with_decks(&cfg, &decks).await.unwrap_err();
    assert!(matches!(
        err,
        StackToolsError::KeycloakTokenFailed { status: 401, .. }
    ));
}

#[tokio::test]
async fn seed_decks_retries_with_openid_on_invalid_scope() {
    let state = Arc::new(Mutex::new(MockDecksState {
        token_status: 200,
        token_body: r#"{"access_token":"mock-bob-token"}"#.to_string(),
        reject_non_openid_scope: true,
        existing_decks: vec![json!({"id": "existing"})],
        ..Default::default()
    }));
    let base = spawn_mock_keycloak_and_decks(Arc::clone(&state)).await;
    let mut cfg = SeedDecksConfig::new(&base, "players", "main-site", "s", &base, "unused.json");
    cfg.scope = "openid profile email read-decks".to_string();

    let report = run_seed_decks_with_decks(&cfg, &[]).await.unwrap();
    assert!(report.skipped);
    assert_eq!(report.existing_count, 1);

    let guard = state.lock().unwrap();
    assert_eq!(guard.token_forms.len(), 2);
    assert!(guard.token_forms[0].contains("read-decks"));
    assert!(
        guard.token_forms[1].contains("scope=openid&")
            || guard.token_forms[1].ends_with("scope=openid")
    );
    assert!(!guard.token_forms[1].contains("read-decks"));
}
