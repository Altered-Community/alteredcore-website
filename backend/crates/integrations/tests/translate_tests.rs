use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use integrations::error::TranslateError;
use integrations::translate::{
    LibreTranslateClient, LibreTranslateConfig, MAX_TRANSLATE_BYTES, TranslateFormat,
    TranslateRequest,
};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

async fn spawn_mock_translate<F>(
    handler: F,
) -> (
    String,
    Arc<AtomicUsize>,
    Arc<Mutex<Vec<Value>>>,
    tokio::task::JoinHandle<()>,
)
where
    F: Fn(&Value) -> (u16, String) + Send + Sync + 'static,
{
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let hits = Arc::new(AtomicUsize::new(0));
    let payloads = Arc::new(Mutex::new(Vec::new()));
    let hits_clone = Arc::clone(&hits);
    let payloads_clone = Arc::clone(&payloads);
    let handler = Arc::new(handler);

    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let hits = Arc::clone(&hits_clone);
            let payloads = Arc::clone(&payloads_clone);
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
                let header_str = String::from_utf8_lossy(&raw[..header_end]);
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

                hits.fetch_add(1, Ordering::SeqCst);
                let parsed: Value =
                    serde_json::from_slice(&raw[header_end..header_end + content_len])
                        .unwrap_or(Value::Null);
                let (status, resp_body) = handler(&parsed);
                payloads.lock().unwrap().push(parsed);

                let resp = format!(
                    "HTTP/1.1 {status} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{resp_body}",
                    resp_body.len()
                );
                let _ = socket.write_all(resp.as_bytes()).await;
            });
        }
    });

    (format!("http://{addr}"), hits, payloads, handle)
}

#[tokio::test]
async fn translates_html_and_text_with_optional_api_key_and_validates_inputs() {
    let (base, hits, payloads, server) = spawn_mock_translate(|body| {
        if body["q"] == "trigger-500" {
            return (500, json!({"error": "Quota exceeded"}).to_string());
        }
        if body["q"] == "trigger-503" {
            return (503, "Service Unavailable".to_string());
        }
        if body["q"] == "trigger-bad-json" {
            return (200, json!({"wrongField": "oops"}).to_string());
        }
        let translated = format!("FR({})", body["q"].as_str().unwrap_or(""));
        (200, json!({"translatedText": translated}).to_string())
    })
    .await;

    // 1. With API key and HTML format via from_base_url (appends /translate)
    let client =
        LibreTranslateClient::new(LibreTranslateConfig::from_base_url(&base, Some("my-key".into())))
            .unwrap();
    assert_eq!(client.config().endpoint_url, format!("{base}/translate"));

    let out = client
        .translate(&TranslateRequest {
            content: "<p>Hello</p>".to_string(),
            source: "en".to_string(),
            target: "fr".to_string(),
            format: TranslateFormat::Html,
        })
        .await
        .unwrap();
    assert_eq!(out, "FR(<p>Hello</p>)");

    // 2. Whitespace-only input short-circuits with zero HTTP calls
    let empty_out = client
        .translate(&TranslateRequest {
            content: "   \n\t ".to_string(),
            source: "en".to_string(),
            target: "fr".to_string(),
            format: TranslateFormat::Html,
        })
        .await
        .unwrap();
    assert_eq!(empty_out, "");
    assert_eq!(hits.load(Ordering::SeqCst), 1);

    // 3. Without API key and plain text format
    let no_key_client =
        LibreTranslateClient::new(LibreTranslateConfig::new(format!("{base}/translate"), None))
            .unwrap();
    let txt_out = no_key_client
        .translate(&TranslateRequest {
            content: "Hello".to_string(),
            source: "en".to_string(),
            target: "fr".to_string(),
            format: TranslateFormat::Text,
        })
        .await
        .unwrap();
    assert_eq!(txt_out, "FR(Hello)");

    // 4. Validation errors (zero HTTP calls)
    assert!(matches!(
        client
            .translate(&TranslateRequest {
                content: "a".repeat(MAX_TRANSLATE_BYTES + 1),
                source: "en".to_string(),
                target: "fr".to_string(),
                format: TranslateFormat::Html,
            })
            .await,
        Err(TranslateError::ContentTooLarge { .. })
    ));
    assert!(matches!(
        client
            .translate(&TranslateRequest {
                content: "Hello".to_string(),
                source: "en".to_string(),
                target: "en".to_string(),
                format: TranslateFormat::Html,
            })
            .await,
        Err(TranslateError::InvalidLanguagePair { .. })
    ));
    assert!(matches!(
        client
            .translate(&TranslateRequest {
                content: "Hello".to_string(),
                source: "es".to_string(),
                target: "fr".to_string(),
                format: TranslateFormat::Html,
            })
            .await,
        Err(TranslateError::InvalidLanguagePair { .. })
    ));

    // 5. require_api_key enforces configured check matching admin/translate.php
    let mut strict_cfg = LibreTranslateConfig::new(format!("{base}/translate"), None);
    strict_cfg.require_api_key = true;
    let strict_client = LibreTranslateClient::new(strict_cfg).unwrap();
    assert!(!strict_client.is_configured());
    assert!(matches!(
        strict_client
            .translate(&TranslateRequest {
                content: "Hi".to_string(),
                source: "en".to_string(),
                target: "fr".to_string(),
                format: TranslateFormat::Html,
            })
            .await,
        Err(TranslateError::NotConfigured)
    ));

    // 6. Upstream error normalization (JSON error, plain non-200, missing translatedText)
    match client
        .translate(&TranslateRequest {
            content: "trigger-500".to_string(),
            source: "en".to_string(),
            target: "fr".to_string(),
            format: TranslateFormat::Text,
        })
        .await
    {
        Err(TranslateError::Upstream { status: 500, message }) => {
            assert_eq!(message, "Quota exceeded");
        }
        other => panic!("unexpected result: {other:?}"),
    }

    match client
        .translate(&TranslateRequest {
            content: "trigger-503".to_string(),
            source: "en".to_string(),
            target: "fr".to_string(),
            format: TranslateFormat::Text,
        })
        .await
    {
        Err(TranslateError::Upstream { status: 503, message }) => {
            assert_eq!(message, "Translation service unavailable (HTTP 503)");
        }
        other => panic!("unexpected result: {other:?}"),
    }

    assert!(matches!(
        client
            .translate(&TranslateRequest {
                content: "trigger-bad-json".to_string(),
                source: "en".to_string(),
                target: "fr".to_string(),
                format: TranslateFormat::Text,
            })
            .await,
        Err(TranslateError::UnexpectedResponse)
    ));

    let sent = payloads.lock().unwrap().clone();
    assert_eq!(sent[0]["format"], "html");
    assert_eq!(sent[0]["api_key"], "my-key");
    assert_eq!(sent[1]["format"], "text");
    assert!(sent[1].get("api_key").is_none());

    server.abort();
}
