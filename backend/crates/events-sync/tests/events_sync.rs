use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use chrono::{DateTime, TimeZone, Utc};
use events_sync::*;
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

type MockHandler = Box<dyn Fn(&HttpRequest) -> Result<HttpResponse, EventsSyncError> + Send + Sync>;

/// Deterministic mock HTTP transport recording all requests with zero live network calls.
struct MockTransport {
    requests: Mutex<Vec<HttpRequest>>,
    handler: MockHandler,
}

impl MockTransport {
    fn new<F>(handler: F) -> Arc<Self>
    where
        F: Fn(&HttpRequest) -> Result<HttpResponse, EventsSyncError> + Send + Sync + 'static,
    {
        Arc::new(Self {
            requests: Mutex::new(Vec::new()),
            handler: Box::new(handler),
        })
    }

    fn call_count(&self) -> usize {
        self.requests.lock().unwrap().len()
    }

    fn requests(&self) -> Vec<HttpRequest> {
        self.requests.lock().unwrap().clone()
    }
}

impl HttpTransport for MockTransport {
    fn send<'a>(
        &'a self,
        req: HttpRequest,
    ) -> BoxFuture<'a, Result<HttpResponse, EventsSyncError>> {
        Box::pin(async move {
            self.requests.lock().unwrap().push(req.clone());
            (self.handler)(&req)
        })
    }
}

fn fixture_path(rel: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("..")
        .join("features")
        .join("events")
        .join("data")
        .join(rel)
}

// ── 1. ATT API Client, Caching, & Response Normalization ─────────────────────────────────────

#[tokio::test]
async fn att_api_override_does_not_mutate_saved_key_and_search_flags_errors() {
    // Mirrors WPF-008 & WPF-014 from EventsRegressionsTest.php
    let status = Arc::new(AtomicUsize::new(200));
    let status_ref = Arc::clone(&status);

    let mock = MockTransport::new(move |_req| {
        let code = status_ref.load(Ordering::SeqCst) as u16;
        if code == 200 {
            Ok(HttpResponse {
                status: 200,
                body: r#"{"tournaments":[],"total":0,"limit":50,"offset":0}"#.to_string(),
                content_type: Some("application/json".to_string()),
            })
        } else {
            Ok(HttpResponse {
                status: code,
                body: String::new(),
                content_type: None,
            })
        }
    });

    let client = AttClient::with_transport(
        AttClientConfig {
            api_key: Some("saved_prod_key".to_string()),
            ..AttClientConfig::default()
        },
        mock.clone(),
    );

    // Override key test
    let ok = client.test_connection(Some("temp_test_key")).await.unwrap();
    assert!(ok);
    assert_eq!(client.api_key(), Some("saved_prod_key"));
    let reqs = mock.requests();
    assert!(
        reqs[0]
            .headers
            .iter()
            .any(|(k, v)| k == "X-API-Key" && v == "temp_test_key"),
        "expected override X-API-Key header"
    );
    assert!(reqs[0].url.contains("tournaments/upcoming?limit=1"));

    // HTTP 200 empty results -> error=false
    let ok_empty = client
        .search_tournaments_lenient(&AttSearchParams {
            limit: 10,
            offset: 0,
            ..AttSearchParams::default()
        })
        .await;
    assert!(!ok_empty.error);
    assert_eq!(ok_empty.tournaments.len(), 0);
    assert_eq!(ok_empty.total, 0);

    // HTTP 502 -> error=true
    status.store(502, Ordering::SeqCst);
    let failed = client
        .search_tournaments_lenient(&AttSearchParams {
            limit: 10,
            offset: 5,
            ..AttSearchParams::default()
        })
        .await;
    assert!(failed.error);
    assert_eq!(failed.limit, 10);
    assert_eq!(failed.offset, 5);
}

#[tokio::test]
async fn att_upcoming_cache_hit_miss_expiry_and_disk_persistence() {
    let dir = TempDir::new().unwrap();
    let cache_path = dir.path().join("att-upcoming.json");

    let mock = MockTransport::new(|req| {
        Ok(HttpResponse {
            status: 200,
            body: json!({
                "tournaments": [{
                    "id": "t-1",
                    "name": format!("Call for {}", req.url),
                    "date": "2026-07-15T18:30:00+00:00",
                    "location": "Paris, France",
                    "format": "constructed_standard",
                    "playerCount": 12,
                    "maxPlayers": 32
                }],
                "total": 1,
                "limit": 50,
                "offset": 0
            })
            .to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    let cfg = AttClientConfig {
        api_key: Some("k".to_string()),
        upcoming_cache_path: Some(cache_path.clone()),
        upcoming_cache_ttl: Duration::from_secs(300),
        ..AttClientConfig::default()
    };
    let client = AttClient::with_transport(cfg.clone(), mock.clone());

    let t0 = 1_780_000_000_i64;
    let r1 = client
        .get_upcoming_tournaments_at(50, 0, Duration::from_secs(300), t0)
        .await
        .unwrap();
    assert_eq!(r1.tournaments.len(), 1);
    assert_eq!(mock.call_count(), 1);

    // Same key within TTL -> cache hit
    let r2 = client
        .get_upcoming_tournaments_at(50, 0, Duration::from_secs(300), t0 + 100)
        .await
        .unwrap();
    assert_eq!(r2, r1);
    assert_eq!(mock.call_count(), 1);

    // Different pagination key -> cache miss
    let _ = client
        .get_upcoming_tournaments_at(25, 25, Duration::from_secs(300), t0 + 100)
        .await
        .unwrap();
    assert_eq!(mock.call_count(), 2);

    // New client instance reloads unexpired cache from disk
    let mock2 = MockTransport::new(|_| panic!("should hit disk cache without HTTP"));
    let client2 = AttClient::with_transport(cfg, mock2);
    let r3 = client2
        .get_upcoming_tournaments_at(50, 0, Duration::from_secs(300), t0 + 200)
        .await
        .unwrap();
    assert_eq!(r3, r1);

    // After TTL expiry -> re-fetches
    let _ = client
        .get_upcoming_tournaments_at(50, 0, Duration::from_secs(300), t0 + 301)
        .await
        .unwrap();
    assert_eq!(mock.call_count(), 3);
}

#[tokio::test]
async fn att_real_reqwest_client_talks_to_local_loopback_mock() {
    // End-to-end wire test of ReqwestTransport against a local TcpListener (zero external network).
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    let server = tokio::spawn(async move {
        let (mut stream, _) = listener.accept().await.unwrap();
        let mut buf = [0_u8; 4096];
        let n = stream.read(&mut buf).await.unwrap();
        let req_text = String::from_utf8_lossy(&buf[..n]).to_string();
        assert!(req_text.starts_with("GET /api/v1/tournaments/upcoming?limit=5&offset=0 HTTP/1.1"));
        assert!(
            req_text
                .to_ascii_lowercase()
                .contains("x-api-key: local-test-key")
        );

        let body = r#"{"tournaments":[{"id":777,"name":"Loopback Cup","startDate":"2026-08-01T14:00:00+00:00","venue":"Tours, France","format":"sealed","playerCount":8,"maxPlayers":16,"distance":12.34}],"total":1,"limit":5,"offset":0}"#;
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        stream.write_all(resp.as_bytes()).await.unwrap();
    });

    let client = AttClient::new(AttClientConfig {
        base_url: format!("http://{addr}/api/v1"),
        api_key: Some("local-test-key".to_string()),
        upcoming_cache_ttl: Duration::ZERO,
        ..AttClientConfig::default()
    })
    .unwrap();

    let res = client.get_upcoming_tournaments(5, 0).await.unwrap();
    server.await.unwrap();

    assert_eq!(res.total, Some(1));
    assert_eq!(res.tournaments.len(), 1);
    let raw = &res.tournaments[0];
    assert_eq!(raw.id, "777");
    assert_eq!(raw.raw_date(), "2026-08-01T14:00:00+00:00");
    assert_eq!(raw.effective_location(), "Tours, France");

    let view = normalize_physical_event(
        raw,
        "fr",
        chrono_tz::Europe::Paris,
        ATT_TOURNAMENT_BASE_URL,
    );
    assert_eq!(view.formatted_date, "1 août 2026 à 14:00");
    assert_eq!(
        view.start_instant_iso.as_deref(),
        Some("2026-08-01T12:00:00Z")
    );
    assert!(view.start_has_time);
    assert_eq!(view.format, "Scellé");
    assert_eq!(view.players, "8 / 16");
    assert_eq!(view.distance, Some(12.3));
    assert_eq!(view.url, "https://altered-tournament-tools.com/tournaments/777");
    assert_eq!(view.source, "physical");
}

#[test]
fn att_venue_normalization_and_online_classification() {
    let raw: AttRawTournament = serde_json::from_value(json!({
        "id": "abc 123",
        "name": "Palermo Open",
        "location": "Multiplayer, Palermo, Italy",
        "countryCode": "it",
        "eventType": "Store Championship",
        "tier": "Regional",
        "format": "custom_multi_pod",
        "playerCount": 24,
        "maxPlayers": 0
    }))
    .unwrap();

    let venue = normalize_venue(&raw);
    assert_eq!(venue.venue.as_deref(), Some("Multiplayer"));
    assert_eq!(venue.city.as_deref(), Some("Palermo"));
    assert_eq!(venue.country.as_deref(), Some("Italy"));
    assert_eq!(venue.country_code.as_deref(), Some("IT"));
    assert_eq!(
        venue.geocode_candidates(),
        vec![
            "Multiplayer, Palermo, Italy",
            "Palermo, Italy",
            "Italy"
        ]
    );

    let cls = classify_att_event(&raw);
    assert!(!cls.is_online);
    assert_eq!(cls.event_type.as_deref(), Some("Store Championship"));
    assert_eq!(cls.tier.as_deref(), Some("Regional"));

    // URL encoding and maxPlayers=0 omission
    let view = normalize_physical_event(&raw, "en", chrono_tz::Europe::Rome, ATT_TOURNAMENT_BASE_URL);
    assert_eq!(view.players, "24");
    assert_eq!(view.format, "Custom Multi Pod");
    assert_eq!(
        view.url,
        "https://altered-tournament-tools.com/tournaments/abc%20123"
    );

    // Online heuristic & explicit flag
    let online_raw: AttRawTournament = serde_json::from_value(json!({
        "id": "o1",
        "name": "Discord Cup",
        "location": "Online — Discord Webcam"
    }))
    .unwrap();
    assert!(classify_att_event(&online_raw).is_online);
}

#[test]
fn date_formatting_preserves_literal_wall_clock_across_all_languages() {
    // Mirrors PFB-012 from EventsRegressionsTest.php
    let fr = format_date("2026-07-15T18:30:00+00:00", "fr");
    assert_eq!(fr, "15 juillet 2026 à 18:30");

    assert_eq!(
        format_date("2026-07-15T18:30:00+00:00", "de"),
        "15. Juli 2026 um 18:30 Uhr"
    );
    assert_eq!(
        format_date("2026-07-15T18:30:00+00:00", "es"),
        "15 de julio de 2026 a las 18:30"
    );
    assert_eq!(
        format_date("2026-07-15T18:30:00+00:00", "it"),
        "15 luglio 2026 alle 18:30"
    );
    assert_eq!(
        format_date("2026-07-15T18:30:00+00:00", "en"),
        "July 15, 2026 at 6:30 PM"
    );
    assert_eq!(format_date("2026-07-15", "fr"), "15 juillet 2026");
    assert_eq!(format_date("2026-07-15", "en"), "July 15, 2026");
    assert_eq!(format_date("not-a-date", "fr"), "not-a-date");

    // Physical instant strips incorrect +00:00 and applies venue TZ (CET winter vs CEST summer)
    assert_eq!(
        phys_start_instant_iso(Some("2026-01-15T18:30:00+00:00"), chrono_tz::Europe::Paris),
        Some("2026-01-15T17:30:00Z".to_string())
    );
    assert_eq!(
        phys_start_instant_iso(Some("2026-07-15T18:30:00+00:00"), chrono_tz::Europe::Paris),
        Some("2026-07-15T16:30:00Z".to_string())
    );
    // DST spring-forward gap in Europe/Paris (2026-03-29 02:00 -> 03:00) resolves cleanly
    assert_eq!(
        phys_start_instant_iso(Some("2026-03-29T02:30:00+00:00"), chrono_tz::Europe::Paris),
        Some("2026-03-29T01:30:00Z".to_string())
    );
}

// ── 2. BGA Tournaments JSON Parsing, Validation, & Admin Persistence ─────────────────────────

#[test]
fn bga_real_fixture_parses_all_13_rows_and_preserves_allow_undo_and_tz() {
    // Mirrors WPF-001 against the committed features/events/data/bga-tournaments.json
    let path = fixture_path("bga-tournaments.json");
    let loaded = load_bga_tournaments_from_path(&path);

    assert!(loaded.scraped);
    assert_eq!(loaded.count, 13);
    assert_eq!(loaded.tournaments.len(), 13);
    assert_eq!(loaded.exported_at.as_deref(), Some("2026-06-01"));

    let false_count = loaded
        .tournaments
        .iter()
        .filter(|t| t.allow_undo == Some(false))
        .count();
    let none_count = loaded
        .tournaments
        .iter()
        .filter(|t| t.allow_undo.is_none())
        .count();
    assert_eq!(false_count, 9, "must preserve all 9 allow_undo=false rows");
    assert_eq!(none_count, 4, "4 rows have 'player preference' -> None");

    // Root timezone is Europe/Berlin (CEST = UTC+2 in June 2026):
    // Week 13 starts 2026-06-08T21:00 Berlin -> 2026-06-08T19:00:00Z
    let week13 = loaded
        .tournaments
        .iter()
        .find(|t| t.id == 566_604)
        .expect("Week 13 row present");
    assert_eq!(week13.start_date.as_deref(), Some("2026-06-08"));
    assert!(week13.start_has_time);
    assert_eq!(
        week13.start_instant_iso.as_deref(),
        Some("2026-06-08T19:00:00Z")
    );
    assert_eq!(week13.status, "register");
    assert_eq!(
        week13.rules_format.as_deref(),
        Some("Standard No Unique — 40-60 cards, standard rules without unique")
    );

    // Full status maps to 'register' while preserving status_label
    let bully = loaded
        .tournaments
        .iter()
        .find(|t| t.id == 567_087)
        .expect("Sandbox Bully Battle present");
    assert_eq!(bully.status, "register");
    assert_eq!(bully.status_label, "Full");

    // Filter options are naturally sorted & deduplicated
    let opts = collect_bga_filter_options(&loaded.tournaments);
    assert_eq!(
        opts.paces,
        vec!["Real-Time".to_string(), "Turn-Based".to_string()]
    );
    assert_eq!(
        opts.decks,
        vec![
            "Sandbox".to_string(),
            "Singleton No Unique".to_string(),
            "Standard All Uniques".to_string(),
            "Standard No Unique".to_string(),
        ]
    );
    assert!(opts.formats.contains(&"Swiss System".to_string()));

    // Upcoming filter at 2026-06-05T00:00:00Z excludes June 2-4 events
    let now = Utc.with_ymd_and_hms(2026, 6, 5, 0, 0, 0).unwrap();
    let upcoming = filter_bga_upcoming_tournaments(&loaded.tournaments, now);
    assert!(upcoming.len() < 13 && !upcoming.is_empty());
    assert!(upcoming.iter().all(|t| {
        let dt = DateTime::parse_from_rfc3339(t.start_instant_iso.as_deref().unwrap()).unwrap();
        dt.with_timezone(&Utc) > now
    }));
}

#[test]
fn bga_allow_undo_url_sanitization_status_mapping_and_source_tz() {
    // WPF-001 allow_undo matrix
    assert_eq!(parse_scraped_allow_undo(Some(&json!(true))), Some(true));
    assert_eq!(parse_scraped_allow_undo(Some(&json!(false))), Some(false));
    assert_eq!(parse_scraped_allow_undo(Some(&Value::Null)), None);
    assert_eq!(parse_scraped_allow_undo(Some(&json!(""))), None);
    assert_eq!(parse_scraped_allow_undo(Some(&json!("true"))), Some(true));
    assert_eq!(parse_scraped_allow_undo(Some(&json!("FALSE"))), Some(false));
    assert_eq!(parse_scraped_allow_undo(Some(&json!("yes"))), Some(true));
    assert_eq!(parse_scraped_allow_undo(Some(&json!("no"))), Some(false));
    assert_eq!(parse_scraped_allow_undo(Some(&json!(1))), Some(true));
    assert_eq!(parse_scraped_allow_undo(Some(&json!(0))), Some(false));
    assert_eq!(
        parse_scraped_allow_undo(Some(&json!("player preference"))),
        None
    );
    assert_eq!(parse_scraped_allow_undo(Some(&json!(["nested"]))), None);

    // WPF-010 URL sanitization
    assert_eq!(
        sanitize_http_url(
            Some(&json!("https://boardgamearena.com/tournament?id=555")),
            "https://fallback.test"
        ),
        "https://boardgamearena.com/tournament?id=555"
    );
    assert_eq!(
        sanitize_http_url(Some(&json!("javascript:alert(1)")), "https://fallback.test"),
        "https://fallback.test"
    );
    assert_eq!(
        sanitize_http_url(
            Some(&json!("data:text/html,<svg/onload=alert(1)>")),
            "https://fallback.test"
        ),
        "https://fallback.test"
    );
    assert_eq!(
        sanitize_http_url(Some(&json!("https://bad host/path")), "https://fallback.test"),
        "https://fallback.test"
    );

    let xss_scraped = normalize_scraped_bga_tournament(
        json!({"id": "12345", "series": "Test", "url": "javascript:alert(1)"})
            .as_object()
            .unwrap(),
    );
    assert_eq!(xss_scraped.url, format!("{BGA_TOURNAMENT_BASE_URL}12345"));

    let xss_legacy = normalize_bga_tournament(
        json!({"id": 67890, "url": "javascript:void(0)"})
            .as_object()
            .unwrap(),
    );
    assert_eq!(xss_legacy.url, format!("{BGA_TOURNAMENT_BASE_URL}67890"));

    // PFB-013 status classification
    for done in [
        "Finished",
        "Completed",
        "Ended",
        "Terminé",
        "Cancelled",
        "Annulé",
    ] {
        assert_eq!(map_scraped_bga_status(done).0, "finished", "label={done}");
    }
    assert_eq!(map_scraped_bga_status("Open to registrations").0, "register");
    assert_eq!(map_scraped_bga_status("In progress").0, "progress");
    assert_eq!(map_scraped_bga_status("Scheduled").0, "future");

    // WPF-026#4 source timezone resolution
    assert_eq!(
        resolve_bga_datetime_source_tz(
            json!({"datetime_timezone": "America/New_York", "timezone": "Europe/Berlin"})
                .as_object()
                .unwrap(),
            None
        ),
        chrono_tz::America::New_York
    );
    assert_eq!(
        resolve_bga_datetime_source_tz(
            json!({"timezone": "Europe/Berlin"}).as_object().unwrap(),
            None
        ),
        chrono_tz::Europe::Berlin
    );
    assert_eq!(
        resolve_bga_datetime_source_tz(
            json!({"timezone": "Mars/Olympus"}).as_object().unwrap(),
            None
        ),
        chrono_tz::Europe::Paris
    );
    assert_eq!(
        resolve_bga_datetime_source_tz(
            json!({"timezone": "Europe/Berlin"}).as_object().unwrap(),
            Some(json!({"start_timezone": "UTC"}).as_object().unwrap())
        ),
        chrono_tz::UTC
    );

    // Date-only BGA instant uses 12:00:00 in source TZ
    assert_eq!(
        bga_start_instant_iso(Some("2026-06-15"), chrono_tz::Europe::Paris),
        Some("2026-06-15T10:00:00Z".to_string())
    );
    // Date inference from text (legacy rows)
    assert_eq!(
        infer_bga_date_from_text("Championship 20260615 Finals"),
        Some("2026-06-15".to_string())
    );
    assert_eq!(infer_bga_date_from_text("Invalid 20260230"), None);
}

#[test]
fn bga_upload_validation_canonicalization_and_admin_add() {
    // Mirrors PFB-003, PFB-011, WPF-016
    let bad_norm = normalize_scraped_bga_tournament(
        json!({
            "id": "888",
            "name": ["nested"],
            "series": ["nested"],
            "tournament_format": ["nested"],
            "deck_format": ["nested"],
            "status": ["nested"]
        })
        .as_object()
        .unwrap(),
    );
    assert_eq!(bad_norm.name, "");
    assert_eq!(bad_norm.deck_format, None);
    assert_eq!(bga_deck_format_label(Some(&json!(["nested"]))), "");

    let dir = TempDir::new().unwrap();
    let bga_path = dir.path().join("bga-tournaments.json");
    let seed = serde_json::to_string_pretty(&json!({
        "scraped_at": "2026-01-01",
        "tournaments": [{"id": "999", "name": "Seed", "tournament_format": "Swiss System"}]
    }))
    .unwrap();
    fs::write(&bga_path, &seed).unwrap();

    // Corrupt non-scalar field rejected BEFORE modifying disk
    let corrupt = json!({
        "scraped_at": "2026-12-06",
        "tournaments": [{"id": "1", "name": "Ok", "deck_format": {"bad": true}}]
    })
    .to_string();
    let err = save_bga_tournaments_json_file(&corrupt, &bga_path, Some(BGA_UPLOAD_MAX_BYTES))
        .unwrap_err();
    assert_eq!(err, BgaUploadError::InvalidJson);
    assert_eq!(fs::read_to_string(&bga_path).unwrap(), seed);

    // Oversized upload rejected
    let too_big = save_bga_tournaments_json_file(&corrupt, &bga_path, Some(10)).unwrap_err();
    assert_eq!(too_big.code(), "too_large");

    // scraped_at + list canonicalizes into top-level tournaments
    let list_payload = json!({
        "scraped_at": "2026-12-06",
        "timezone": "America/New_York",
        "list": [{
            "id": "42",
            "name": "List Cup",
            "series": "S",
            "tournament_format": "Swiss System",
            "deck_format": "Standard All Uniques"
        }]
    })
    .to_string();
    let saved_count =
        save_bga_tournaments_json_file(&list_payload, &bga_path, Some(BGA_UPLOAD_MAX_BYTES))
            .unwrap();
    assert_eq!(saved_count, 1);
    let saved_doc: Value =
        serde_json::from_str(&fs::read_to_string(&bga_path).unwrap()).unwrap();
    assert_eq!(saved_doc["tournaments"].as_array().unwrap().len(), 1);
    assert!(saved_doc.get("list").is_none());
    assert_eq!(saved_doc["total"], 1);

    // No stray .tmp files (WPF-016)
    let tmp_files: Vec<_> = fs::read_dir(dir.path())
        .unwrap()
        .filter_map(Result::ok)
        .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
        .collect();
    assert!(tmp_files.is_empty());

    // PFB-011: save_bga_scraped_data preserves root `timezone` instead of injecting `datetime_timezone`
    let now = Utc.with_ymd_and_hms(2026, 6, 10, 12, 0, 0).unwrap();
    let mut tz_doc = json!({
        "timezone": "UTC",
        "tournaments": [{"id": "42", "name": "UTC Cup", "tournament_format": "Swiss System"}]
    });
    assert_eq!(save_bga_scraped_data(&mut tz_doc, &bga_path, now).unwrap(), 1);
    let disk_doc: Value = serde_json::from_str(&fs::read_to_string(&bga_path).unwrap()).unwrap();
    assert_eq!(disk_doc["timezone"], "UTC");
    assert!(disk_doc.get("datetime_timezone").is_none());

    // Admin add tournament (also tests camelCase deserialization matching admin-api-contract.md!)
    let input: BgaAdminAddInput = serde_json::from_value(json!({
        "id": "566604",
        "name": "Weekly Altered",
        "series": "Official Altered Reunion",
        "startDate": "2026-12-25",
        "startTime": "",
        "tournamentFormat": "Swiss System",
        "deckFormat": "Standard All Uniques",
        "gameMode": "Normal - Custom Decks & Starter Decks",
        "gamePace": "Turn-Based",
        "allowUndo": "1",
        "playersMax": 64,
        "url": "https://boardgamearena.com/tournament?id=566604"
    }))
    .unwrap();
    let new_total = add_bga_tournament_from_admin(&input, &bga_path, now).unwrap();
    assert_eq!(new_total, 2);

    // Duplicate ID rejected
    let dup = add_bga_tournament_from_admin(&input, &bga_path, now).unwrap_err();
    assert_eq!(dup, BgaAddError::DuplicateId);

    // Default start_time=12:00 and allow_undo=true stored cleanly
    let after_add: Value = serde_json::from_str(&fs::read_to_string(&bga_path).unwrap()).unwrap();
    let added = &after_add["tournaments"][1];
    assert_eq!(added["start_datetime"], "2026-12-25T12:00");
    assert_eq!(added["allow_undo"], true);
    assert_eq!(added["players_max"], 64);

    // Validation errors on bad admin input
    let mut bad = input.clone();
    bad.id = "abc".to_string();
    assert_eq!(
        build_bga_scrape_row_from_input(&bad, &[], &["Standard All Uniques".to_string()])
            .unwrap_err(),
        BgaAddError::InvalidId
    );
    bad.id = "123".to_string();
    bad.game_pace = "Blitz".to_string();
    assert_eq!(
        build_bga_scrape_row_from_input(&bad, &[], &["Standard All Uniques".to_string()])
            .unwrap_err(),
        BgaAddError::InvalidPace
    );
}

// ── 3. Frontier Season & Brand Matching ──────────────────────────────────────────────────────

#[test]
fn frontier_seasons_crud_date_windows_and_short_labels() {
    let s1 = FrontierSeasonInput {
        id: Some("fs_01".to_string()),
        name: "Frontier #4".to_string(),
        start_date: "2026-04-20".to_string(),
        end_date: "2026-05-10".to_string(),
        color: Some("#2F6FED".to_string()),
    };
    let s2 = FrontierSeasonInput {
        id: None,
        name: "Season 3".to_string(),
        start_date: "2026-05-05".to_string(),
        end_date: "2026-06-01".to_string(),
        color: None,
    };

    let list = upsert_frontier_season(&[], &s1).unwrap();
    let list = upsert_frontier_season(&list, &s2).unwrap();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].id, "fs_01");
    assert_eq!(list[0].color, "#2f6fed");
    assert_eq!(list[1].color, FRONTIER_DEFAULT_COLOR);

    // Invalid start > end rejected
    assert_eq!(
        upsert_frontier_season(
            &list,
            &FrontierSeasonInput {
                name: "Bad".to_string(),
                start_date: "2026-06-10".to_string(),
                end_date: "2026-06-01".to_string(),
                ..FrontierSeasonInput::default()
            }
        )
        .unwrap_err(),
        FrontierSeasonError::Invalid
    );

    // Date matching (single, overlapping, boundary, out-of-range)
    assert_eq!(
        frontier_season_for_date("2026-04-20T18:00:00Z", &list)
            .map(|s| s.id.as_str()),
        Some("fs_01")
    );
    assert_eq!(frontier_seasons_for_date("2026-05-07", &list).len(), 2);
    assert!(frontier_season_for_date("2026-04-19", &list).is_none());

    // Frontier format matching
    assert!(is_bga_frontier_format(Some("Frontier (Pool 4)")));
    assert!(!is_bga_frontier_format(Some("Standard All Uniques")));
    assert_eq!(
        frontier_color_for_bga_event(Some("Frontier (Pool 4)"), "2026-05-03", &list).as_deref(),
        Some("#2f6fed")
    );
    assert_eq!(
        frontier_color_for_bga_event(Some("Standard All Uniques"), "2026-05-03", &list),
        None
    );

    // Compact labels
    assert_eq!(frontier_short_label("Frontier #4"), "#4");
    assert_eq!(frontier_short_label("Season 3"), "S3");
    assert_eq!(frontier_short_label("Alpha"), "Alpha");
    assert_eq!(frontier_short_label("LongSeason"), "LongS…");

    // Round-trip JSON + delete
    let json_str = serialize_frontier_seasons_json(&list).unwrap();
    let reloaded = load_frontier_seasons_json(&json_str);
    assert_eq!(reloaded, list);
    let after_del = delete_frontier_season(&reloaded, "fs_01").unwrap();
    assert_eq!(after_del.len(), 1);
    assert_eq!(
        delete_frontier_season(&after_del, "missing").unwrap_err(),
        FrontierSeasonError::NotFound
    );
}

#[test]
fn event_brand_matching_and_weekday_recurrence() {
    // Mirrors events-calendar.spec.ts brand & weekday tests
    let raw_input: EventBrandInput = serde_json::from_value(json!({
        "id": "b1",
        "name": "Re:Union",
        "matchName": "Monday Cup",
        "matchSeries": "",
        "source": "bga",
        "showEveryWeekday": 1,
        "logoFile": "../../uploads/brand_reunion.png",
        "logoUrl": "/uploads/brand_reunion.png"
    }))
    .unwrap();
    let brand = normalize_event_brand(&raw_input, false).unwrap();
    assert_eq!(brand.logo_file, "brand_reunion.png");
    assert!(brand.show_every_weekday);

    let public_brands = event_brands_for_js(&[brand]);
    assert_eq!(public_brands.len(), 1);

    let bga_ev = BrandMatchSubject {
        name: "Monday Cup #1",
        series: "Re:Union Cup",
        source: EventSource::Bga,
    };
    let phys_ev = BrandMatchSubject {
        name: "Monday Cup #1",
        series: "",
        source: EventSource::Physical,
    };

    assert!(event_matches_brand(bga_ev, &public_brands[0]));
    assert!(!event_matches_brand(phys_ev, &public_brands[0]));
    assert_eq!(
        primary_brand_for_event(bga_ev, &public_brands).map(|b| b.id.as_str()),
        Some("b1")
    );

    // 2026-05-04 is a Monday -> recurs on 2026-05-11 (Monday), not 2026-05-05 (Tuesday)
    let mut by_date: HashMap<String, Vec<(String, String, EventSource)>> = HashMap::new();
    by_date.insert(
        "2026-05-04".to_string(),
        vec![(
            "Monday Cup #1".to_string(),
            "Re:Union Cup".to_string(),
            EventSource::Bga,
        )],
    );
    fn as_subject(item: &(String, String, EventSource)) -> BrandMatchSubject<'_> {
        BrandMatchSubject {
            name: &item.0,
            series: &item.1,
            source: item.2,
        }
    }
    let fills = weekday_fills_for_month(&by_date, &public_brands, 2026, 5, as_subject);

    let mon11 = day_matching_brands(
        &[],
        "2026-05-11",
        BrandSource::All,
        &public_brands,
        &fills,
        as_subject,
    );
    assert_eq!(mon11.len(), 1);
    assert_eq!(mon11[0].id, "b1");

    let tue5 = day_matching_brands(
        &[],
        "2026-05-05",
        BrandSource::All,
        &public_brands,
        &fills,
        as_subject,
    );
    assert!(tue5.is_empty());

    // Hidden when filtering physical only
    let mon11_phys = day_matching_brands(
        &[],
        "2026-05-11",
        BrandSource::Physical,
        &public_brands,
        &fills,
        as_subject,
    );
    assert!(mon11_phys.is_empty());
}

// ── 4. Offline tzf-rs Timezone Resolution & Nominatim Caching/Quotas ─────────────────────────

#[test]
fn offline_tzf_rs_resolves_world_cities_and_chrono_tz_offsets() {
    assert_eq!(
        timezone_from_coords(48.8566, 2.3522),
        Some(chrono_tz::Europe::Paris)
    );
    assert_eq!(
        timezone_from_coords(40.7128, -74.0060),
        Some(chrono_tz::America::New_York)
    );
    assert_eq!(
        timezone_from_coords(35.6762, 139.6503),
        Some(chrono_tz::Asia::Tokyo)
    );
    assert_eq!(
        timezone_from_coords(45.4642, 9.1900),
        Some(chrono_tz::Europe::Rome)
    );
    assert_eq!(
        timezone_from_coords(46.5197, 6.6323),
        Some(chrono_tz::Europe::Zurich)
    );
    assert_eq!(
        timezone_from_coords(-33.8688, 151.2093),
        Some(chrono_tz::Australia::Sydney)
    );
    assert_eq!(timezone_from_coords(95.0, 0.0), None);
    assert_eq!(timezone_name_from_coords(95.0, 0.0), "UTC");

    // chrono-tz winter vs summer UTC offsets for Europe/Paris
    let winter = Utc.with_ymd_and_hms(2026, 1, 15, 12, 0, 0).unwrap();
    let summer = Utc.with_ymd_and_hms(2026, 7, 15, 12, 0, 0).unwrap();
    assert_eq!(utc_offset_seconds_at(chrono_tz::Europe::Paris, winter), 3600);
    assert_eq!(utc_offset_seconds_at(chrono_tz::Europe::Paris, summer), 7200);
}

#[tokio::test]
async fn nominatim_seed_cache_suffix_fallback_negative_cache_and_batch_flush() {
    let dir = TempDir::new().unwrap();
    let runtime_tz_path = dir.path().join("phys-tz-cache.json");
    let seed_tz_path = fixture_path("phys-tz-cache.json");

    let mock = MockTransport::new(|req| {
        assert!(
            req.headers
                .iter()
                .any(|(k, v)| k == "User-Agent" && v == NOMINATIM_USER_AGENT),
            "must send OSM-compliant User-Agent"
        );
        if req.url.contains("Palermo%2C+Italy") || req.url.contains("Palermo%2C%20Italy") {
            // Only the shorter suffix succeeds (not the leading shop name "Multiplayer")
            if !req.url.contains("Multiplayer") {
                return Ok(HttpResponse {
                    status: 200,
                    body: json!([{
                        "lat": "38.1157",
                        "lon": "13.3615",
                        "address": { "country_code": "it" }
                    }])
                    .to_string(),
                    content_type: Some("application/json".to_string()),
                });
            }
        }
        Ok(HttpResponse {
            status: 200,
            body: "[]".to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    let client = NominatimClient::with_transport(
        NominatimConfig {
            tz_seed_path: Some(seed_tz_path),
            tz_runtime_path: Some(runtime_tz_path.clone()),
            quota: NominatimQuotaConfig {
                max_per_ip_per_min: 100,
                max_global_per_min: 100,
                min_interval_secs: 0,
                quota_path: None,
            },
            ..NominatimConfig::default()
        },
        mock.clone(),
    );

    let budget = NominatimBudget::new(10);

    // 1. Seeded venue from features/events/data/phys-tz-cache.json hits with ZERO HTTP calls!
    assert_eq!(
        client
            .resolve_location_timezone(
                "8 Via Sant'Uguzzone, 20126 Milan, Italy",
                &budget,
                Some("198.51.100.1")
            )
            .await,
        "Europe/Rome"
    );
    assert_eq!(
        client
            .resolve_location_timezone(
                "Place de la Tranchée, 37100 Tours, France",
                &budget,
                Some("198.51.100.1")
            )
            .await,
        "Europe/Paris"
    );
    assert_eq!(mock.call_count(), 0);

    // 2. Suffix fallback inside a batch: "Multiplayer, Palermo, Italy" -> "Palermo, Italy" -> Europe/Rome
    client.begin_tz_batch();
    let tz = client
        .resolve_location_timezone("Multiplayer, Palermo, Italy", &budget, Some("198.51.100.1"))
        .await;
    assert_eq!(tz, "Europe/Rome");
    assert_eq!(mock.call_count(), 2);
    // Not flushed yet while batch is open
    assert!(!runtime_tz_path.exists());
    client.flush_tz_batch().unwrap();
    assert!(runtime_tz_path.exists());

    // Subsequent lookup hits cache (still 2 calls)
    let tz2 = client
        .resolve_location_timezone("Multiplayer, Palermo, Italy", &budget, Some("198.51.100.1"))
        .await;
    assert_eq!(tz2, "Europe/Rome");
    assert_eq!(mock.call_count(), 2);

    // 3. Unknown venue -> negative cache suppresses repeat HTTP calls (WPF-017)
    let unknown = "Nonexistent Test Venue 42";
    assert_eq!(
        client
            .resolve_location_timezone(unknown, &budget, Some("198.51.100.1"))
            .await,
        "UTC"
    );
    assert_eq!(mock.call_count(), 3);
    assert_eq!(
        client
            .resolve_location_timezone(unknown, &budget, Some("198.51.100.1"))
            .await,
        "UTC"
    );
    assert_eq!(mock.call_count(), 3);
}

#[test]
fn nominatim_quota_enforces_spacing_per_ip_and_global_caps() {
    // Mirrors PFB-002 exact test matrix from EventsRegressionsTest.php
    let dir = TempDir::new().unwrap();
    let quota_file = dir.path().join("quota.json");
    let quota = NominatimQuota::new(NominatimQuotaConfig {
        max_per_ip_per_min: 2,
        max_global_per_min: 3,
        min_interval_secs: 1,
        quota_path: Some(quota_file),
    });

    let t0 = 1_700_000_000_i64;
    assert!(quota.try_consume_at(Some("203.0.113.1"), t0));
    assert!(!quota.try_consume_at(Some("203.0.113.2"), t0)); // 1 req/s spacing
    assert!(quota.try_consume_at(Some("203.0.113.1"), t0 + 2)); // 2nd call same IP
    assert!(!quota.try_consume_at(Some("203.0.113.1"), t0 + 4)); // exceeds per-IP cap
    assert!(quota.try_consume_at(Some("203.0.113.2"), t0 + 6)); // other IP under global cap
    assert!(!quota.try_consume_at(Some("203.0.113.3"), t0 + 8)); // exceeds global cap

    // Budget cap stops outbound calls after 5 lookups (WPF-017)
    let budget = NominatimBudget::new(5);
    for _ in 0..5 {
        assert!(budget.try_consume());
    }
    assert!(!budget.try_consume());
}

#[tokio::test]
async fn nominatim_city_geocode_utf8_folding_and_separate_negative_cache() {
    // Mirrors PFB-002 from EventsRegressionsTest.php
    let dir = TempDir::new().unwrap();
    let pos_path = dir.path().join("city-pos.json");
    let neg_path = dir.path().join("city-neg.json");

    // Pre-fill positive cache to capacity (200 entries)
    let pos_cache = ExpiringCache::<CityCoordinates>::with_disk(pos_path.clone(), 200);
    let now = Utc::now().timestamp();
    for i in 0..200 {
        pos_cache.insert_at(
            format!("city-{i}"),
            Some(CityCoordinates {
                lat: 48.0,
                lon: 2.0,
                display_name: format!("City {i}"),
            }),
            86_400,
            now,
        );
    }

    let mock = MockTransport::new(|req| {
        if req.url.contains("Orl") || req.url.contains("ORL") {
            return Ok(HttpResponse {
                status: 200,
                body: json!([{"lat": "47.9", "lon": "1.9", "display_name": "Orléans"}]).to_string(),
                content_type: Some("application/json".to_string()),
            });
        }
        Ok(HttpResponse {
            status: 200,
            body: "[]".to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    let client = NominatimClient::with_transport(
        NominatimConfig {
            city_pos_cache_path: Some(pos_path.clone()),
            city_neg_cache_path: Some(neg_path),
            quota: NominatimQuotaConfig {
                min_interval_secs: 0,
                ..NominatimQuotaConfig::default()
            },
            ..NominatimConfig::default()
        },
        mock.clone(),
    );

    let budget = NominatimBudget::new(10);

    // Rejects <2 chars or numeric-only input without hitting HTTP
    assert!(client.geocode_city("a", &budget, None).await.is_none());
    assert!(client.geocode_city("12345", &budget, None).await.is_none());
    assert_eq!(mock.call_count(), 0);

    // Negative lookup stays cached despite 200 positive entries
    assert!(
        client
            .geocode_city("UnknownVilleXYZ", &budget, None)
            .await
            .is_none()
    );
    assert_eq!(mock.call_count(), 1);
    assert!(
        client
            .geocode_city("unknownvillexyz", &budget, None)
            .await
            .is_none()
    );
    assert_eq!(mock.call_count(), 1);
    assert_eq!(
        read_expiring_disk_cache::<CityCoordinates>(&pos_path, Utc::now().timestamp()).len(),
        200
    );

    // UTF-8 case folding: Orléans == ORLÉANS
    let c1 = client
        .geocode_city("Orléans", &budget, None)
        .await
        .expect("Orléans geocoded");
    assert!((c1.lat - 47.9).abs() < 0.01);
    assert_eq!(mock.call_count(), 2);

    let c2 = client
        .geocode_city("ORLÉANS", &budget, None)
        .await
        .expect("ORLÉANS hits UTF-8 cache");
    assert!((c2.lat - 47.9).abs() < 0.01);
    assert_eq!(mock.call_count(), 2);
}

#[tokio::test(start_paused = true)]
async fn nominatim_wait_mode_paces_outbound_requests_with_tokio_time() {
    let mock = MockTransport::new(|_| {
        Ok(HttpResponse {
            status: 200,
            body: json!([{"lat": "48.8566", "lon": "2.3522", "address": {"country_code": "fr"}}])
                .to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    let client = NominatimClient::with_transport(
        NominatimConfig {
            rate_limit_mode: RateLimitMode::Wait,
            min_request_interval: Duration::from_secs(1),
            ..NominatimConfig::default()
        },
        mock.clone(),
    );

    let budget = NominatimBudget::new(5);
    let start = tokio::time::Instant::now();
    assert_eq!(
        client
            .resolve_location_timezone("Venue Alpha, Paris", &budget, None)
            .await,
        "Europe/Paris"
    );
    assert_eq!(
        client
            .resolve_location_timezone("Venue Beta, Paris", &budget, None)
            .await,
        "Europe/Paris"
    );
    let elapsed = start.elapsed();
    assert!(
        elapsed >= Duration::from_secs(1),
        "expected >= 1s virtual pacing delay, got {elapsed:?}"
    );
    assert_eq!(mock.call_count(), 2);
}

// ── 5. Event State & Data Aggregation (api/data.php & api/state.php) ─────────────────────────

#[tokio::test]
async fn events_data_endpoint_contract_matches_api_data_php() {
    let mock = MockTransport::new(|_| {
        Ok(HttpResponse {
            status: 200,
            body: json!({
                "tournaments": [{"id": "p1", "name": "Paris Open"}],
                "total": 1,
                "limit": 50,
                "offset": 0
            })
            .to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    // Missing API key -> 503 NO_API_KEY
    let no_key_svc = EventsSyncService::new(
        AttClient::with_transport(AttClientConfig::default(), mock.clone()),
        NominatimClient::with_transport(NominatimConfig::default(), mock.clone()),
    );
    let err = no_key_svc.fetch_events_data(50, 0).await.unwrap_err();
    assert_eq!(err, EventsDataError::NoApiKey);
    assert_eq!(err.status_code(), 503);
    assert_eq!(err.to_json_body()["code"], "NO_API_KEY");

    // Configured key -> 200 JSON payload
    let svc = EventsSyncService::new(
        AttClient::with_transport(
            AttClientConfig {
                api_key: Some("valid".to_string()),
                ..AttClientConfig::default()
            },
            mock.clone(),
        ),
        NominatimClient::with_transport(NominatimConfig::default(), mock),
    );
    let data = svc.fetch_events_data(50, 0).await.unwrap();
    assert_eq!(data.total, 1);
    assert_eq!(data.limit, 50);
    assert_eq!(data.offset, 0);
    assert_eq!(data.tournaments[0].id, "p1");
}

#[tokio::test]
async fn events_state_aggregation_matches_api_state_php_and_angular_contract() {
    let att_mock = MockTransport::new(|req| {
        if req.method == HttpMethod::Post && req.url.ends_with("/tournaments/search") {
            let body: Value = serde_json::from_str(req.body.as_deref().unwrap()).unwrap();
            assert_eq!(body["location"], "Lyon");
            assert_eq!(body["radius"], 100);
            assert_eq!(body["dateFrom"], "2026-06-01");
            assert!(body.get("dateTo").is_none()); // invalid date filtered out
            return Ok(HttpResponse {
                status: 200,
                body: json!({
                    "tournaments": [{
                        "id": "lyon-1",
                        "name": "Lyon Regional",
                        "date": "2026-06-12T10:00:00+00:00",
                        "location": "Place de la Tranchée, 37100 Tours, France",
                        "format": "constructed_standard",
                        "playerCount": 32,
                        "maxPlayers": 64,
                        "distance": 4.26,
                        "description": "Big event"
                    }],
                    "total": 1,
                    "limit": 50,
                    "offset": 0
                })
                .to_string(),
                content_type: Some("application/json".to_string()),
            });
        }
        Ok(HttpResponse {
            status: 200,
            body: json!({
                "tournaments": [{
                    "id": "milan-1",
                    "name": "Milan Store Cup",
                    "date": "2026-06-10T18:00:00+00:00",
                    "location": "8 Via Sant'Uguzzone, 20126 Milan, Italy",
                    "format": "draft",
                    "playerCount": 16
                }],
                "total": 1
            })
            .to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    let nom_mock = MockTransport::new(|req| {
        if req.url.contains("Lyon") {
            return Ok(HttpResponse {
                status: 200,
                body: json!([{"lat": "45.7640", "lon": "4.8357", "display_name": "Lyon, France"}])
                    .to_string(),
                content_type: Some("application/json".to_string()),
            });
        }
        Ok(HttpResponse {
            status: 200,
            body: "[]".to_string(),
            content_type: Some("application/json".to_string()),
        })
    });

    let service = EventsSyncService::new(
        AttClient::with_transport(
            AttClientConfig {
                api_key: Some("k".to_string()),
                ..AttClientConfig::default()
            },
            att_mock,
        ),
        NominatimClient::with_transport(
            NominatimConfig {
                tz_seed_path: Some(fixture_path("phys-tz-cache.json")),
                quota: NominatimQuotaConfig {
                    min_interval_secs: 0,
                    ..NominatimQuotaConfig::default()
                },
                ..NominatimConfig::default()
            },
            nom_mock,
        ),
    );

    let bga_json = json!({
        "scraped_at": "2026-06-01",
        "timezone": "Europe/Berlin",
        "tournaments": [
            {
                "id": "501",
                "name": "Frontier Weekly",
                "series": "Re:Union Cup",
                "start_datetime": "2026-06-15T20:00",
                "tournament_format": "Swiss System",
                "deck_format": "Frontier (Pool 4)",
                "game_mode": "Normal",
                "game_pace": "Real-Time",
                "players_max": 64,
                "allow_undo": false,
                "status": "Open to registrations",
                "url": "https://boardgamearena.com/tournament?id=501"
            },
            {
                "id": "502",
                "name": "Past Cup",
                "series": "Old",
                "start_datetime": "2026-05-01T20:00",
                "tournament_format": "Swiss System",
                "deck_format": "Standard All Uniques",
                "game_pace": "Turn-Based",
                "status": "Open to registrations"
            }
        ]
    })
    .to_string();

    let ctx = EventsStateContext {
        bga_data: load_bga_tournaments_from_str(&bga_json),
        frontier_seasons: vec![FrontierSeason {
            id: "fs4".to_string(),
            name: "Frontier #4".to_string(),
            start_date: "2026-06-01".to_string(),
            end_date: "2026-06-30".to_string(),
            color: "#2f6fed".to_string(),
        }],
        frontier_logo_url: "/uploads/p_reunion-events/brands/frontier.png".to_string(),
        event_brands: vec![EventBrandPublic {
            id: "b_reunion".to_string(),
            name: "Re:Union".to_string(),
            match_name: "".to_string(),
            match_series: "Re:Union".to_string(),
            source: BrandSource::Bga,
            show_every_weekday: false,
            logo_url: "/uploads/p_reunion-events/brands/reunion.png".to_string(),
        }],
    };

    let now = Utc.with_ymd_and_hms(2026, 6, 1, 0, 0, 0).unwrap();

    // 1. Default upcoming view
    let default_state = service
        .build_events_state(&EventsStateQuery::default(), &ctx, now)
        .await;
    assert!(!default_state.error);
    assert!(!default_state.is_search);
    assert!(!default_state.city_not_found);
    assert_eq!(default_state.physical.len(), 1);
    assert_eq!(
        default_state.physical[0].start_instant_iso.as_deref(),
        Some("2026-06-10T16:00:00Z")
    );
    assert_eq!(default_state.bga.len(), 1); // Past Cup filtered out
    assert_eq!(default_state.bga[0].deck_format, "Frontier");
    assert_eq!(
        default_state.bga[0].frontier_color.as_deref(),
        Some("#2f6fed")
    );
    assert_eq!(default_state.bga[0].allow_undo, Some(false));

    // Verify exact serialized JSON keys match Angular EventsStatePayload
    let serialized = serde_json::to_value(&default_state).unwrap();
    for key in [
        "error",
        "cityNotFound",
        "isSearch",
        "totalResults",
        "physical",
        "bga",
        "bgaExportedAt",
        "bgaFilterOpts",
        "bgaListUrl",
        "frontierSeasons",
        "frontierLogoUrl",
        "eventBrands",
    ] {
        assert!(serialized.get(key).is_some(), "missing JSON key `{key}`");
    }
    assert!(serialized["physical"][0].get("formattedDate").is_some());
    assert!(serialized["bga"][0].get("frontierColor").is_some());

    // 2. City search with valid dateFrom & invalid dateTo
    let search_state = service
        .build_events_state(
            &EventsStateQuery {
                lang: "en".to_string(),
                city: Some("Lyon".to_string()),
                radius: Some(100),
                date_from: Some("2026-06-01".to_string()),
                date_to: Some("2026-02-30".to_string()),
                ..EventsStateQuery::default()
            },
            &ctx,
            now,
        )
        .await;
    assert!(search_state.is_search);
    assert!(!search_state.city_not_found);
    assert_eq!(search_state.total_results, 1);
    assert_eq!(search_state.physical[0].distance, Some(4.3));
    assert_eq!(search_state.physical[0].format, "Standard Constructed");

    // 3. City not found skips ATT search
    let missing_city_state = service
        .build_events_state(
            &EventsStateQuery {
                city: Some("AtlantisNowhere".to_string()),
                ..EventsStateQuery::default()
            },
            &ctx,
            now,
        )
        .await;
    assert!(missing_city_state.is_search);
    assert!(missing_city_state.city_not_found);
    assert!(!missing_city_state.error);
    assert!(missing_city_state.physical.is_empty());

    // 4. Unified events & filtering
    let unified = build_unified_events(&default_state);
    assert_eq!(unified.len(), 2);
    let frontier_only = filter_unified_events(
        &unified,
        &EventFilter {
            frontier_only: true,
            brand_id: Some("b_reunion".to_string()),
            frontier_season_id: Some("fs4".to_string()),
            ..EventFilter::default()
        },
    );
    assert_eq!(frontier_only.len(), 1);
    assert_eq!(frontier_only[0].id, "b-501");
    assert_eq!(frontier_only[0].brand_name.as_deref(), Some("Re:Union"));
}

#[test]
fn bga_legacy_payload_status_filter_sorting_and_download_fallback() {
    let legacy_json = json!({
        "exported_at": "2026-06-01T12:00:00Z",
        "data": {
            "list": [
                {"id": 10, "name": "Beta Future", "status": "future", "championship_name": "Season 20260701"},
                {"id": 11, "name": "Alpha Progress", "status": "progress", "name_extra": true, "start_date": "2026-06-20"},
                {"id": 12, "name": "Done Event", "status": "finished", "start_date": "2026-06-01"},
                {"id": 13, "name": "Open Cup", "status": "register", "name": "Cup 20260625", "is_official": 1, "progress": 0.5},
                {"id": 0, "name": "Skipped Zero Id", "status": "register"}
            ]
        }
    })
    .to_string();

    let loaded = load_bga_tournaments_from_str(&legacy_json);
    assert!(!loaded.scraped);
    assert_eq!(loaded.count, 3);
    // Legacy sort order: progress (0) -> register (1) -> future (2)
    let ids: Vec<i64> = loaded.tournaments.iter().map(|t| t.id).collect();
    assert_eq!(ids, vec![11, 13, 10]);
    assert_eq!(
        loaded.tournaments[2].start_date.as_deref(),
        Some("2026-07-01")
    );
    assert_eq!(
        loaded.tournaments[2].date_source.as_deref(),
        Some("inferred_name")
    );
    assert!(loaded.tournaments[1].is_official);
    assert_eq!(loaded.tournaments[1].progress, Some(0.5));

    // Legacy upload canonicalizes into wrapper object
    let now = Utc.with_ymd_and_hms(2026, 6, 1, 12, 0, 0).unwrap();
    let prepared = validate_and_prepare_bga_upload(&legacy_json, None, now).unwrap();
    assert!(!prepared.scraped);
    assert_eq!(prepared.count, 3);
    assert_eq!(prepared.document["source"], "boardgamearena");
    assert_eq!(prepared.document["game_id"], 1909);

    // Download helper falls back to empty scrape doc when file is absent
    let dir = TempDir::new().unwrap();
    let missing_path = dir.path().join("missing-bga.json");
    let fallback: Value =
        serde_json::from_str(&bga_tournaments_download_json(&missing_path, now)).unwrap();
    assert_eq!(fallback["total"], 0);
    assert_eq!(fallback["datetime_timezone"], BGA_DATETIME_SOURCE_TZ);

    // Status labels & natural sort
    assert_eq!(format_bga_status("register", "fr"), "Inscriptions ouvertes");
    assert_eq!(format_bga_status("progress", "de"), "Läuft");
    assert_eq!(format_bga_status("finished", "es"), "Finalizado");
    assert_eq!(format_bga_status("future", "it"), "Pianificato");
    assert_eq!(format_bga_status("register", "en"), "Registration open");

    let mut labels = vec!["Week 10", "Week 2", "week 1"];
    labels.sort_by(|a, b| natural_cmp_case_insensitive(a, b));
    assert_eq!(labels, vec!["week 1", "Week 2", "Week 10"]);
}

#[test]
fn phys_tz_cache_real_fixture_all_valid_and_bounded_eviction() {
    let seed = fixture_path("phys-tz-cache.json");
    let cache = PhysTzCache::with_paths(Some(seed), None, 2000);
    let snap = cache.snapshot();
    assert_eq!(snap.len(), 13);
    for (loc, tz_name) in &snap {
        assert!(
            validate_iana_timezone(tz_name).is_some(),
            "invalid IANA tz `{tz_name}` for `{loc}`"
        );
    }

    // Bounded PhysTzCache drops oldest entries when exceeding max_entries
    let small = PhysTzCache::in_memory(2);
    small.insert("A", "Europe/Paris").unwrap();
    small.insert("B", "Europe/Rome").unwrap();
    small.insert("C", "Asia/Tokyo").unwrap();
    assert_eq!(small.get("A"), None);
    assert_eq!(small.get("B").as_deref(), Some("Europe/Rome"));
    assert_eq!(small.get("C").as_deref(), Some("Asia/Tokyo"));

    // ExpiringCache tie-break eviction keeps newest entries on equal `exp`
    let exp_cache = ExpiringCache::<String>::in_memory(2);
    exp_cache.insert_at("first", Some("1".to_string()), 60, 1000);
    exp_cache.insert_at("second", Some("2".to_string()), 60, 1000);
    exp_cache.insert_at("third", Some("3".to_string()), 60, 1000);
    assert_eq!(exp_cache.get_at("first", 1010), None);
    assert_eq!(exp_cache.get_at("second", 1010).as_deref(), Some("2"));
    assert_eq!(exp_cache.get_at("third", 1010).as_deref(), Some("3"));

    // Atomic overwrite replaces existing file with no stray .tmp files
    let dir = TempDir::new().unwrap();
    let target = dir.path().join("atomic.json");
    write_file_atomic(&target, br#"{"v":1}"#).unwrap();
    write_file_atomic(&target, br#"{"v":2}"#).unwrap();
    assert_eq!(fs::read_to_string(&target).unwrap(), r#"{"v":2}"#);
    assert!(
        fs::read_dir(dir.path())
            .unwrap()
            .filter_map(Result::ok)
            .all(|e| !e.file_name().to_string_lossy().ends_with(".tmp"))
    );
}

#[test]
fn event_brand_crud_and_legacy_monday_alias() {
    // Missing logo on create rejected
    let input = EventBrandInput {
        name: "Monday TOPCUT".to_string(),
        match_name: "topcut".to_string(),
        show_every_monday: true,
        ..EventBrandInput::default()
    };
    assert_eq!(
        upsert_event_brand(&[], &input, None).unwrap_err(),
        EventBrandError::EmptyFile
    );

    // Create succeeds with logo file
    let brands = upsert_event_brand(&[], &input, Some("topcut.png")).unwrap();
    assert_eq!(brands.len(), 1);
    assert!(brands[0].show_every_weekday);
    assert_eq!(brands[0].logo_file, "topcut.png");

    // Edit preserves existing logo file when no new file is uploaded
    let edit_input = EventBrandInput {
        id: Some(brands[0].id.clone()),
        name: "Monday TOPCUT v2".to_string(),
        match_name: "topcut".to_string(),
        show_every_weekday: true,
        ..EventBrandInput::default()
    };
    let updated = upsert_event_brand(&brands, &edit_input, None).unwrap();
    assert_eq!(updated[0].name, "Monday TOPCUT v2");
    assert_eq!(updated[0].logo_file, "topcut.png");

    // Serialize + reload hydrates logo_url
    let json_str = serialize_event_brands_json(&updated).unwrap();
    let reloaded = load_event_brands_json(&json_str, |f| format!("/uploads/{f}"));
    assert_eq!(reloaded.len(), 1);
    assert_eq!(reloaded[0].logo_url, "/uploads/topcut.png");

    // Delete removes brand and returns deleted record
    let (remaining, removed) = delete_event_brand(&reloaded, &reloaded[0].id).unwrap();
    assert!(remaining.is_empty());
    assert_eq!(removed.logo_file, "topcut.png");
    assert_eq!(
        delete_event_brand(&remaining, "missing").unwrap_err(),
        EventBrandError::NotFound
    );
}

#[tokio::test]
async fn events_state_explicit_coords_radius_clamp_and_upstream_error_degradation() {
    let att_mock = MockTransport::new(|req| {
        if req.method == HttpMethod::Post {
            let body: Value = serde_json::from_str(req.body.as_deref().unwrap()).unwrap();
            assert_eq!(body["latitude"], 48.8566);
            assert_eq!(body["longitude"], 2.3522);
            assert_eq!(body["radius"], 500); // clamped from 9999
            return Ok(HttpResponse {
                status: 502,
                body: String::new(),
                content_type: None,
            });
        }
        Ok(HttpResponse {
            status: 500,
            body: String::new(),
            content_type: None,
        })
    });
    let nom_mock = MockTransport::new(|_| panic!("explicit lat/lon must not call Nominatim"));

    let service = EventsSyncService::new(
        AttClient::with_transport(AttClientConfig::default(), att_mock),
        NominatimClient::with_transport(NominatimConfig::default(), nom_mock),
    );

    let ctx = EventsStateContext {
        bga_data: load_bga_tournaments_from_path(&fixture_path("bga-tournaments.json")),
        ..EventsStateContext::default()
    };
    let now = Utc.with_ymd_and_hms(2026, 6, 1, 0, 0, 0).unwrap();

    let state = service
        .build_events_state(
            &EventsStateQuery {
                lat: Some(48.8566),
                lon: Some(2.3522),
                radius: Some(9999),
                ..EventsStateQuery::default()
            },
            &ctx,
            now,
        )
        .await;

    assert!(state.is_search);
    assert!(state.error);
    assert!(!state.city_not_found);
    assert!(state.physical.is_empty());
    // BGA tournaments are still served even when ATT upstream fails
    assert_eq!(state.bga.len(), 13);
}

#[tokio::test]
async fn service_with_key_overrides_and_isolates_upcoming_cache() {
    let dir = TempDir::new().unwrap();
    let seen_keys = Arc::new(Mutex::new(Vec::<Option<String>>::new()));
    let seen_ref = Arc::clone(&seen_keys);

    let att_mock = MockTransport::new(move |req| {
        let key = req
            .headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case("X-API-Key"))
            .map(|(_, v)| v.clone());
        seen_ref.lock().unwrap().push(key.clone());
        Ok(HttpResponse {
            status: 200,
            body: json!({
                "tournaments": [{
                    "id": key.clone().unwrap_or_else(|| "none".to_string()),
                    "name": "Event",
                    "date": "2026-07-15T18:30:00+00:00",
                    "location": "Paris, France"
                }],
                "total": 1,
                "limit": 50,
                "offset": 0
            })
            .to_string(),
            content_type: Some("application/json".to_string()),
        })
    });
    let nom_mock = MockTransport::new(|_| panic!("unexpected Nominatim call"));
    let nominatim = NominatimClient::with_transport(NominatimConfig::default(), nom_mock);
    nominatim
        .tz_cache()
        .insert("Paris, France", "Europe/Paris".to_string())
        .unwrap();
    let service = EventsSyncService::new(
        AttClient::with_transport(
            AttClientConfig {
                api_key: None,
                upcoming_cache_path: Some(dir.path().join("att-upcoming.json")),
                upcoming_cache_ttl: Duration::from_secs(300),
                ..AttClientConfig::default()
            },
            att_mock,
        ),
        nominatim,
    );

    // Without override key -> NoApiKey
    assert!(matches!(
        service.fetch_events_data(50, 0).await,
        Err(EventsDataError::NoApiKey)
    ));

    // Per-call overrides do not mutate service and do not share cache entries
    let a = service
        .fetch_events_data_with_key(50, 0, Some("key-a"))
        .await
        .unwrap();
    let b = service
        .fetch_events_data_with_key(50, 0, Some("key-b"))
        .await
        .unwrap();
    let a_cached = service
        .fetch_events_data_with_key(50, 0, Some("key-a"))
        .await
        .unwrap();
    assert_eq!(a.tournaments[0].id, "key-a");
    assert_eq!(b.tournaments[0].id, "key-b");
    assert_eq!(a_cached.tournaments[0].id, "key-a");
    assert_eq!(service.att().api_key(), None);
    assert_eq!(
        *seen_keys.lock().unwrap(),
        vec![Some("key-a".to_string()), Some("key-b".to_string())]
    );

    let ctx = EventsStateContext {
        bga_data: BgaLoadedData::default(),
        ..EventsStateContext::default()
    };
    let state_b = service
        .build_events_state_with_key(
            &EventsStateQuery::default(),
            &ctx,
            Utc.with_ymd_and_hms(2026, 6, 1, 0, 0, 0).unwrap(),
            Some("key-b"),
        )
        .await;
    assert!(!state_b.error);
    assert_eq!(state_b.physical[0].id, "key-b");
}

#[test]
fn nominatim_quota_persists_safely_under_concurrent_access() {
    let dir = TempDir::new().unwrap();
    let path = dir.path().join("nominatim-quota.json");
    let quota = Arc::new(NominatimQuota::new(NominatimQuotaConfig {
        max_per_ip_per_min: 50,
        max_global_per_min: 50,
        min_interval_secs: 0,
        quota_path: Some(path.clone()),
    }));

    let t0 = 1_780_000_000_i64;
    let handles: Vec<_> = (0..8)
        .map(|i| {
            let q = Arc::clone(&quota);
            std::thread::spawn(move || {
                let ip = format!("198.51.100.{i}");
                for step in 0..5 {
                    assert!(q.try_consume_at(Some(&ip), t0 + step));
                }
            })
        })
        .collect();
    for h in handles {
        h.join().unwrap();
    }

    // Re-read persisted file and confirm valid JSON with all 40 entries recorded (no lost updates).
    let raw = fs::read_to_string(&path).unwrap();
    let val: Value = serde_json::from_str(&raw).expect("valid quota JSON");
    assert_eq!(val["global"].as_array().unwrap().len(), 40);
    quota.reset();
    assert!(!path.exists());
}
