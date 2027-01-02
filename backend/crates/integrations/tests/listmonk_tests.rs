use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use content_html::{
    NewsletterArticle, NewsletterConfig, NewsletterLang, build_bilingual_newsletter,
};
use integrations::error::ListmonkError;
use integrations::listmonk::{
    ListAction, ListmonkClient, ListmonkConfig, SaveNewsCampaignRequest, SubscribeOutcome,
    SubscribeRequest, SubscriberStatus, UpdateSubscriberRequest, escape_listmonk_subject,
    is_valid_email, normalize_public_subscribe_outcome,
};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Debug, Clone)]
struct RecordedReq {
    method: String,
    path: String,
    auth: Option<String>,
    body: String,
}

async fn spawn_mock_listmonk<F>(
    handler: F,
) -> (String, Arc<Mutex<Vec<RecordedReq>>>, tokio::task::JoinHandle<()>)
where
    F: Fn(&RecordedReq) -> (u16, Value) + Send + Sync + 'static,
{
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let recorded_clone = Arc::clone(&recorded);
    let handler = Arc::new(handler);

    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let recorded = Arc::clone(&recorded_clone);
            let handler = Arc::clone(&handler);
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                let header_end;
                loop {
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    if n == 0 {
                        return;
                    }
                    raw.extend_from_slice(&buf[..n]);
                    if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
                        header_end = pos + 4;
                        break;
                    }
                }
                let header_str = String::from_utf8_lossy(&raw[..header_end]).to_string();
                let content_len: usize = header_str
                    .lines()
                    .find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        k.eq_ignore_ascii_case("content-length")
                            .then(|| v.trim().parse().ok())
                            .flatten()
                    })
                    .unwrap_or(0);

                while raw.len() < header_end + content_len {
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    raw.extend_from_slice(&buf[..n]);
                }

                let first_line = header_str.lines().next().unwrap_or("");
                let mut parts = first_line.split_whitespace();
                let method = parts.next().unwrap_or("").to_string();
                let path = parts.next().unwrap_or("").to_string();
                let auth = header_str.lines().find_map(|l| {
                    let (k, v) = l.split_once(':')?;
                    k.eq_ignore_ascii_case("authorization")
                        .then(|| v.trim().to_string())
                });
                let body = String::from_utf8_lossy(&raw[header_end..header_end + content_len])
                    .to_string();

                let req = RecordedReq {
                    method,
                    path,
                    auth,
                    body,
                };
                let (status, json_body) = handler(&req);
                recorded.lock().unwrap().push(req);

                let resp_bytes = serde_json::to_vec(&json_body).unwrap();
                let resp = format!(
                    "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    resp_bytes.len()
                );
                let _ = socket.write_all(resp.as_bytes()).await;
                let _ = socket.write_all(&resp_bytes).await;
            });
        }
    });

    (format!("http://{addr}"), recorded, handle)
}

fn test_config(base_url: String, double_opt_in: bool) -> ListmonkConfig {
    ListmonkConfig {
        base_url,
        api_user: "website".to_string(),
        api_token: "secret".to_string(),
        list_en: 1,
        list_fr: 2,
        template_id: Some(5),
        double_opt_in,
        connect_timeout: Duration::from_secs(2),
        timeout: Duration::from_secs(5),
    }
}

#[test]
fn email_validation_subject_escape_and_double_opt_in_normalization() {
    assert!(is_valid_email("alice@example.test"));
    assert!(is_valid_email("o'brien+tag@sub.example.org"));
    assert!(!is_valid_email(""));
    assert!(!is_valid_email("not-an-email"));
    assert!(!is_valid_email("a\\b@example.com"));
    assert!(!is_valid_email("a\0b@example.com"));
    assert!(!is_valid_email(&format!("{}@example.com", "a".repeat(250))));

    assert_eq!(
        escape_listmonk_subject("Subj {{ .Subscriber.Email }}"),
        "Subj {{ \"{{\" }} .Subscriber.Email }}"
    );

    // WPC-009: anonymous double opt-in normalizes all outcomes to Pending.
    assert_eq!(
        normalize_public_subscribe_outcome(SubscribeOutcome::Already, true, false),
        SubscribeOutcome::Pending
    );
    assert_eq!(
        normalize_public_subscribe_outcome(SubscribeOutcome::Blocklisted, true, false),
        SubscribeOutcome::Pending
    );
    assert_eq!(
        normalize_public_subscribe_outcome(SubscribeOutcome::Blocklisted, true, true),
        SubscribeOutcome::Blocklisted
    );
    assert_eq!(
        normalize_public_subscribe_outcome(SubscribeOutcome::Subscribed, false, false),
        SubscribeOutcome::Subscribed
    );
}

#[tokio::test]
async fn subscribe_single_and_double_opt_in_and_existing_subscriber_flows() {
    let (base, recorded, server) = spawn_mock_listmonk(|req| {
        if req.method == "GET" && req.path.starts_with("/api/subscribers") {
            if req.path.contains("blocklisted%40") {
                return (
                    200,
                    json!({"data": {"results": [{"id": 9, "status": "blocklisted", "lists": []}]}}),
                );
            }
            if req.path.contains("already%40") {
                return (
                    200,
                    json!({"data": {"results": [{"id": 10, "status": "enabled", "lists": [{"id": 1, "subscription_status": "confirmed"}]}]}}),
                );
            }
            if req.path.contains("existing%40") {
                return (
                    200,
                    json!({"data": {"results": [{"id": 11, "status": "enabled", "lists": [{"id": 2, "subscription_status": "unconfirmed"}]}]}}),
                );
            }
            return (200, json!({"data": {"results": []}}));
        }
        (200, json!({"data": {"id": 42}}))
    })
    .await;

    // 1. Single opt-in new subscriber -> preconfirm_subscriptions = true
    let client_single = ListmonkClient::new(test_config(base.clone(), false)).unwrap();
    let mut attribs = BTreeMap::new();
    attribs.insert("source".to_string(), json!("website_home"));
    let outcome = client_single
        .subscribe(&SubscribeRequest {
            email: "Alice@Example.Test".to_string(),
            name: "alice".to_string(),
            lang: "en".to_string(),
            attribs: attribs.clone(),
            double_opt_in: None,
        })
        .await
        .unwrap();
    assert_eq!(outcome, SubscribeOutcome::Subscribed);

    // 2. Double opt-in new subscriber -> preconfirm_subscriptions = false, FR list #2
    let client_double = ListmonkClient::new(test_config(base.clone(), true)).unwrap();
    let outcome = client_double
        .subscribe(&SubscribeRequest {
            email: "new_fr@example.test".to_string(),
            name: "bob".to_string(),
            lang: "fr".to_string(),
            attribs: BTreeMap::new(),
            double_opt_in: None,
        })
        .await
        .unwrap();
    assert_eq!(outcome, SubscribeOutcome::Pending);

    // 3. Existing unconfirmed subscriber in double opt-in mode -> PUT /api/subscribers/lists unconfirmed
    let found = client_double
        .find_subscriber("existing@example.test")
        .await
        .unwrap()
        .unwrap();
    assert!(!found.subscribed);
    assert!(found.pending);
    assert_eq!(found.status, SubscriberStatus::Enabled);

    let outcome = client_double
        .subscribe(&SubscribeRequest {
            email: "existing@example.test".to_string(),
            name: "existing".to_string(),
            lang: "fr".to_string(),
            attribs: BTreeMap::new(),
            double_opt_in: None,
        })
        .await
        .unwrap();
    assert_eq!(outcome, SubscribeOutcome::Pending);

    // 4. Already confirmed & blocklisted
    assert_eq!(
        client_single
            .subscribe(&SubscribeRequest {
                email: "already@example.test".to_string(),
                name: "a".to_string(),
                lang: "en".to_string(),
                attribs: BTreeMap::new(),
                double_opt_in: None,
            })
            .await
            .unwrap(),
        SubscribeOutcome::Already
    );
    assert_eq!(
        client_single
            .subscribe(&SubscribeRequest {
                email: "blocklisted@example.test".to_string(),
                name: "b".to_string(),
                lang: "en".to_string(),
                attribs: BTreeMap::new(),
                double_opt_in: None,
            })
            .await
            .unwrap(),
        SubscribeOutcome::Blocklisted
    );

    // 5. Unsubscribe & update_subscriber & update_subscriber_lists
    assert!(client_single.unsubscribe("missing@example.test").await.unwrap());
    assert!(client_single.unsubscribe("already@example.test").await.unwrap());
    client_single
        .update_subscriber(
            10,
            &UpdateSubscriberRequest {
                email: "already@example.test".to_string(),
                name: "Alice Updated".to_string(),
                status: "enabled".to_string(),
                lists: vec![1, 2],
                attribs,
                preconfirm_subscriptions: true,
            },
        )
        .await
        .unwrap();
    client_single
        .update_subscriber_lists(&[10], ListAction::Remove, &[2], None)
        .await
        .unwrap();

    let reqs = recorded.lock().unwrap().clone();
    // Basic auth header on every request, constructed dynamically from credentials.
    let expected_auth = format!(
        "Basic {}",
        base64::Engine::encode(
            &base64::engine::general_purpose::STANDARD,
            format!("{}:{}", "website", "secret")
        )
    );
    assert!(
        reqs.iter()
            .all(|r| r.auth.as_deref() == Some(expected_auth.as_str()))
    );

    // Verify single opt-in POST payload
    let post_single: Value = serde_json::from_str(&reqs[1].body).unwrap();
    assert_eq!(post_single["email"], "alice@example.test");
    assert_eq!(post_single["lists"], json!([1]));
    assert_eq!(post_single["preconfirm_subscriptions"], true);

    // Verify double opt-in POST payload
    let post_double: Value = serde_json::from_str(&reqs[3].body).unwrap();
    assert_eq!(post_double["lists"], json!([2]));
    assert_eq!(post_double["preconfirm_subscriptions"], false);

    // Verify existing subscriber PUT /api/subscribers/lists payload
    let put_existing: Value = serde_json::from_str(&reqs[6].body).unwrap();
    assert_eq!(reqs[6].method, "PUT");
    assert_eq!(reqs[6].path, "/api/subscribers/lists");
    assert_eq!(put_existing["ids"], json!([11]));
    assert_eq!(put_existing["action"], "add");
    assert_eq!(put_existing["status"], "unconfirmed");

    server.abort();
}

#[tokio::test]
async fn save_news_campaign_numbering_updates_sent_guard_and_content_html_integration() {
    let existing_campaigns = json!({
        "data": {
            "results": [
                {
                    "id": 100,
                    "name": "First News – Newsletter #1",
                    "status": "finished",
                    "tags": ["news-1", "en"]
                },
                {
                    "id": 101,
                    "name": "First News FR – Newsletter #1",
                    "status": "finished",
                    "tags": ["news-1", "fr"]
                },
                {
                    "id": 102,
                    "name": "Second News – Newsletter #2",
                    "status": "running",
                    "tags": ["news-2", "en"]
                },
                {
                    "id": 103,
                    "name": "[news #42 fr] Old Draft",
                    "status": "draft",
                    "tags": []
                }
            ]
        }
    });

    let (base, recorded, server) = spawn_mock_listmonk(move |req| {
        if req.method == "GET" && req.path == "/api/campaigns?no_body=true&per_page=all" {
            return (200, existing_campaigns.clone());
        }
        if req.method == "PUT" && req.path == "/api/campaigns/103" {
            return (200, json!({"data": {"id": 103}}));
        }
        if req.method == "POST" && req.path == "/api/campaigns" {
            return (200, json!({"data": {"id": 200}}));
        }
        (404, json!({"message": "not found"}))
    })
    .await;

    let client = ListmonkClient::new(test_config(base.clone(), false)).unwrap();

    // 1. News #2 FR shares Newsletter #2 because EN was already sent (`running`)!
    let saved_fr = client
        .save_news_campaign(&SaveNewsCampaignRequest {
            news_id: 2,
            lang: "fr".to_string(),
            title: "Deuxième {{ .Subscriber.Email }}".to_string(),
            list_id: 2,
            body: "<p>Bonjour</p>".to_string(),
        })
        .await
        .unwrap();
    assert_eq!(saved_fr.id, 200);
    assert_eq!(saved_fr.number, 2);
    assert!(!saved_fr.updated);

    // 2. Trying to overwrite News #1 EN (`finished`) is refused cleanly!
    let err = client
        .save_news_campaign(&SaveNewsCampaignRequest {
            news_id: 1,
            lang: "en".to_string(),
            title: "Should Fail".to_string(),
            list_id: 1,
            body: "<p>Nope</p>".to_string(),
        })
        .await
        .unwrap_err();
    assert!(matches!(err, ListmonkError::CampaignAlreadySent { .. }));

    // 3. Direct integration with content_html::build_bilingual_newsletter for News #42
    //    (FR updates legacy draft #103 -> Newsletter #3; EN creates new draft #200 -> Newsletter #3).
    let article = NewsletterArticle {
        id: 42,
        slug: Some("spring-update".to_string()),
        title_en: "Spring Update".to_string(),
        title_fr: Some("Mise à jour".to_string()),
        excerpt_en: Some("Summary EN".to_string()),
        excerpt_fr: Some("Résumé FR".to_string()),
        content_en: "<p>Hello players!</p>".to_string(),
        content_fr: Some("<p>Bonjour joueurs !</p>".to_string()),
        image: None,
        youtube_url: None,
    };
    let nl_config = NewsletterConfig::new("https://alteredcore.org", "AlteredCore");
    let bilingual = build_bilingual_newsletter(&article, &[], false, &nl_config).unwrap();

    let results = client
        .save_bilingual_newsletter(42, &bilingual, &[NewsletterLang::Fr, NewsletterLang::En])
        .await;
    assert_eq!(results.len(), 2);
    let fr_res = results[0].1.as_ref().unwrap();
    assert_eq!(fr_res.id, 103);
    assert_eq!(fr_res.number, 3);
    assert!(fr_res.updated);
    let en_res = results[1].1.as_ref().unwrap();
    assert_eq!(en_res.id, 200);
    assert_eq!(en_res.number, 3);
    assert!(!en_res.updated);

    let reqs = recorded.lock().unwrap().clone();
    // Verify RAA-006 subject escaping on first POST
    let first_post: Value = serde_json::from_str(&reqs[1].body).unwrap();
    assert_eq!(
        first_post["subject"],
        "Deuxième {{ \"{{\" }} .Subscriber.Email }}"
    );
    assert_eq!(
        first_post["name"],
        "Deuxième {{ .Subscriber.Email }} – Newsletter #2"
    );
    assert_eq!(first_post["template_id"], 5);
    assert_eq!(first_post["tags"], json!(["news-2", "fr"]));

    // 4. Missing template_id returns TemplateNotConfigured
    let mut no_tpl = test_config(base, false);
    no_tpl.template_id = None;
    let client_no_tpl = ListmonkClient::new(no_tpl).unwrap();
    assert!(matches!(
        client_no_tpl
            .save_news_campaign(&SaveNewsCampaignRequest {
                news_id: 99,
                lang: "en".to_string(),
                title: "Test".to_string(),
                list_id: 1,
                body: "<p>Body</p>".to_string(),
            })
            .await,
        Err(ListmonkError::TemplateNotConfigured)
    ));

    server.abort();
}
