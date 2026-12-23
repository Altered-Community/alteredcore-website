use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};

use base64::Engine as _;
use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE_NO_PAD};
use integrations::error::GitHubError;
use integrations::github::{
    FeedbackServiceMeta, FeedbackSubmission, FeedbackType, GitHubAppConfig, GitHubFeedbackClient,
    default_feedback_types, escape_markdown_inline, format_feedback_issue, mint_app_jwt,
    validate_feedback_input,
};
use rand::SeedableRng;
use rand::rngs::StdRng;
use rsa::RsaPrivateKey;
use rsa::pkcs1::EncodeRsaPrivateKey;
use rsa::pkcs1v15::{Signature, VerifyingKey};
use rsa::pkcs8::{EncodePrivateKey, LineEnding};
use rsa::signature::Verifier;
use serde_json::{Value, json};
use sha2::Sha256;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

#[derive(Debug, Clone)]
struct RecordedReq {
    method: String,
    path: String,
    auth: Option<String>,
    user_agent: Option<String>,
    api_version: Option<String>,
    body: String,
}

async fn spawn_mock_github(
    token_status: u16,
    issue_status: u16,
) -> (String, Arc<Mutex<Vec<RecordedReq>>>, tokio::task::JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let recorded = Arc::new(Mutex::new(Vec::new()));
    let recorded_clone = Arc::clone(&recorded);

    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let recorded = Arc::clone(&recorded_clone);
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
                let header_val = |name: &str| {
                    header_str.lines().find_map(|l| {
                        let (k, v) = l.split_once(':')?;
                        k.eq_ignore_ascii_case(name).then(|| v.trim().to_string())
                    })
                };
                let req = RecordedReq {
                    method,
                    path: path.clone(),
                    auth: header_val("authorization"),
                    user_agent: header_val("user-agent"),
                    api_version: header_val("x-github-api-version"),
                    body: String::from_utf8_lossy(&raw[header_end..header_end + content_len])
                        .to_string(),
                };
                recorded.lock().unwrap().push(req);

                let (status, json_body) = if path.contains("/access_tokens") {
                    (
                        token_status,
                        json!({"token": "ghs_test_installation_token", "expires_at": "2026-12-20T10:00:00Z"}),
                    )
                } else {
                    (
                        issue_status,
                        json!({"html_url": "https://github.com/alteredcore/website/issues/99", "number": 99, "id": 99001}),
                    )
                };

                let resp_bytes = serde_json::to_vec(&json_body).unwrap();
                let resp = format!(
                    "HTTP/1.1 {status} Created\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    resp_bytes.len()
                );
                let _ = socket.write_all(resp.as_bytes()).await;
                let _ = socket.write_all(&resp_bytes).await;
            });
        }
    });

    (format!("http://{addr}"), recorded, handle)
}

static TEST_RSA_KEY: LazyLock<RsaPrivateKey> = LazyLock::new(|| {
    let mut rng = StdRng::seed_from_u64(0xA17E_2ED0);
    RsaPrivateKey::new(&mut rng, 2048).expect("test RSA key generation")
});

#[test]
fn mints_and_verifies_rs256_jwt_from_pkcs1_pkcs8_and_escaped_pem() {
    let private_key = &*TEST_RSA_KEY;
    let verifying_key = VerifyingKey::<Sha256>::new(private_key.to_public_key());

    let pkcs8_pem = private_key.to_pkcs8_pem(LineEnding::LF).unwrap().to_string();
    let pkcs1_pem = private_key
        .to_pkcs1_pem(LineEnding::LF)
        .unwrap()
        .to_string();
    let escaped_pem = pkcs1_pem.replace('\n', "\\n");

    let now = 1_766_210_000i64;
    for pem in [&pkcs8_pem, &pkcs1_pem, &escaped_pem] {
        let jwt = mint_app_jwt(12345, pem, now).unwrap();
        let parts: Vec<&str> = jwt.split('.').collect();
        assert_eq!(parts.len(), 3);

        let header: Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[0]).unwrap()).unwrap();
        assert_eq!(header, json!({"alg": "RS256", "typ": "JWT"}));

        let payload: Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
        assert_eq!(payload["iss"], 12345);
        assert_eq!(payload["iat"], now - 60);
        assert_eq!(payload["exp"], now + 300);

        let sig_bytes = URL_SAFE_NO_PAD.decode(parts[2]).unwrap();
        let signature = Signature::try_from(sig_bytes.as_slice()).unwrap();
        let signing_input = format!("{}.{}", parts[0], parts[1]);
        verifying_key
            .verify(signing_input.as_bytes(), &signature)
            .expect("RS256 JWT signature must verify");
    }
}

#[test]
fn mints_and_verifies_rs256_jwt_from_base64_encoded_pem() {
    let private_key = &*TEST_RSA_KEY;
    let verifying_key = VerifyingKey::<Sha256>::new(private_key.to_public_key());

    let pkcs8_pem = private_key.to_pkcs8_pem(LineEnding::LF).unwrap().to_string();
    let pkcs1_pem = private_key
        .to_pkcs1_pem(LineEnding::LF)
        .unwrap()
        .to_string();

    let b64_pkcs8 = STANDARD.encode(pkcs8_pem.as_bytes());
    let b64_pkcs1 = STANDARD.encode(pkcs1_pem.as_bytes());
    let b64_pkcs8_no_pad = STANDARD_NO_PAD.encode(pkcs8_pem.as_bytes());
    let b64_wrapped = format!(
        "  {}\n{}\r\n  ",
        &b64_pkcs8[..b64_pkcs8.len() / 2],
        &b64_pkcs8[b64_pkcs8.len() / 2..]
    );

    let now = 1_766_210_000i64;
    for encoded in [&b64_pkcs8, &b64_pkcs1, &b64_pkcs8_no_pad, &b64_wrapped] {
        let jwt = mint_app_jwt(54321, encoded, now).unwrap();
        let parts: Vec<&str> = jwt.split('.').collect();
        assert_eq!(parts.len(), 3);

        let payload: Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
        assert_eq!(payload["iss"], 54321);

        let sig_bytes = URL_SAFE_NO_PAD.decode(parts[2]).unwrap();
        let signature = Signature::try_from(sig_bytes.as_slice()).unwrap();
        let signing_input = format!("{}.{}", parts[0], parts[1]);
        verifying_key
            .verify(signing_input.as_bytes(), &signature)
            .expect("RS256 JWT signature from base64 PEM must verify");
    }

    assert!(matches!(
        mint_app_jwt(54321, "!!!not-valid-base64!!!", now),
        Err(GitHubError::InvalidPrivateKey(_))
    ));
    assert!(matches!(
        mint_app_jwt(54321, &STANDARD.encode("just some plain text"), now),
        Err(GitHubError::InvalidPrivateKey(_))
    ));
    assert!(matches!(
        mint_app_jwt(54321, "   ", now),
        Err(GitHubError::InvalidPrivateKey(_))
    ));
}

#[test]
fn markdown_escaping_and_feedback_validation_match_php_regressions() {
    assert_eq!(
        escape_markdown_inline("ALT_CORE_B_AX_01_C"),
        "ALT\\_CORE\\_B\\_AX\\_01\\_C"
    );
    assert_eq!(
        escape_markdown_inline("[click](https://evil.test) <script>"),
        "\\[click\\](https://evil.test) \\<script\\>"
    );
    assert_eq!(
        escape_markdown_inline("line1\r\nline2\n*bold*"),
        "line1 line2 \\*bold\\*"
    );

    let types = default_feedback_types();
    let mut services = HashMap::new();
    services.insert(
        "deckbuilder".to_string(),
        FeedbackServiceMeta {
            gh_label: "deckbuilder".to_string(),
            body_name: "Deckbuilder".to_string(),
        },
    );

    let bad = FeedbackSubmission {
        feedback_type: "unknown".to_string(),
        service: "nope".to_string(),
        title: "abc".to_string(),
        description: "too short".to_string(),
        link: "a".repeat(501),
        username: "alice_test".to_string(),
        site_name: "AlteredCore".to_string(),
    };
    let errs_en = validate_feedback_input(&bad, &types, &services, "en");
    assert_eq!(errs_en.len(), 5);
    assert!(errs_en[4].contains("500 characters"));

    let errs_fr = validate_feedback_input(&bad, &types, &services, "fr");
    assert_eq!(errs_fr.len(), 5);
    assert!(errs_fr[0].contains("type de demande"));

    let good = FeedbackSubmission {
        feedback_type: "bug".to_string(),
        service: "deckbuilder".to_string(),
        title: "Card count\nmismatch".to_string(),
        description: "When I add a unique card the counter stays at zero in my deck.".to_string(),
        link: "ALT_CORE_B_AX_01_C".to_string(),
        username: "alice_test".to_string(),
        site_name: "AlteredCore".to_string(),
    };
    assert!(validate_feedback_input(&good, &types, &services, "en").is_empty());

    let issue = format_feedback_issue(&good, &FeedbackType::Bug.meta(), &services["deckbuilder"]);
    assert_eq!(issue.title, "[Bug] Card count mismatch");
    assert_eq!(issue.labels, vec!["bug", "deckbuilder"]);
    assert!(issue.body.contains("### Related link\nALT\\_CORE\\_B\\_AX\\_01\\_C"));
    assert!(
        issue
            .body
            .contains("*Submitted via AlteredCore by alice\\_test*")
    );
}

#[tokio::test]
async fn exchanges_installation_token_and_creates_github_issue() {
    let private_key = &*TEST_RSA_KEY;
    let pem = private_key
        .to_pkcs1_pem(LineEnding::LF)
        .unwrap()
        .to_string();
    let verifying_key = VerifyingKey::<Sha256>::new(private_key.to_public_key());

    let (base, recorded, server) = spawn_mock_github(201, 201).await;
    let mut config = GitHubAppConfig::new(123, "456", pem, "alteredcore/website");
    config.api_base_url = base;
    let client = GitHubFeedbackClient::new(config).unwrap();

    let submission = FeedbackSubmission {
        feedback_type: "feature".to_string(),
        service: "general".to_string(),
        title: "Add deck export".to_string(),
        description: "Please add a one-click deck export button on the deck view.".to_string(),
        link: "[click](https://evil.test) <script>".to_string(),
        username: "bob_user".to_string(),
        site_name: "AlteredCore".to_string(),
    };
    let service_meta = FeedbackServiceMeta {
        gh_label: "general".to_string(),
        body_name: "Général".to_string(),
    };

    let created = client
        .submit_feedback(&submission, &FeedbackType::Feature.meta(), &service_meta)
        .await
        .unwrap();
    assert_eq!(
        created.html_url,
        "https://github.com/alteredcore/website/issues/99"
    );
    assert_eq!(created.number, Some(99));

    let reqs = recorded.lock().unwrap().clone();
    assert_eq!(reqs.len(), 2);

    // 1. Token exchange request used a cryptographically valid RS256 JWT
    assert_eq!(reqs[0].method, "POST");
    assert_eq!(reqs[0].path, "/app/installations/456/access_tokens");
    assert_eq!(reqs[0].user_agent.as_deref(), Some("alteredcore-website"));
    assert_eq!(reqs[0].api_version.as_deref(), Some("2022-11-28"));
    let jwt = reqs[0]
        .auth
        .as_deref()
        .unwrap()
        .strip_prefix("Bearer ")
        .unwrap();
    let parts: Vec<&str> = jwt.split('.').collect();
    let sig_bytes = URL_SAFE_NO_PAD.decode(parts[2]).unwrap();
    let sig = Signature::try_from(sig_bytes.as_slice()).unwrap();
    verifying_key
        .verify(format!("{}.{}", parts[0], parts[1]).as_bytes(), &sig)
        .expect("JWT sent to GitHub must verify");

    // 2. Issue creation used installation token and escaped Markdown link
    assert_eq!(reqs[1].path, "/repos/alteredcore/website/issues");
    assert_eq!(
        reqs[1].auth.as_deref(),
        Some("Bearer ghs_test_installation_token")
    );
    let body: Value = serde_json::from_str(&reqs[1].body).unwrap();
    assert_eq!(body["title"], "[Feature] Add deck export");
    assert_eq!(body["labels"], json!(["enhancement", "general"]));
    assert!(
        body["body"]
            .as_str()
            .unwrap()
            .contains("\\[click\\](https://evil.test) \\<script\\>")
    );

    server.abort();

    // Non-201 upstream status surfaces GitHubError::ApiStatus
    let (err_base, _, err_server) = spawn_mock_github(401, 201).await;
    let mut err_cfg = GitHubAppConfig::new(
        123,
        "456",
        private_key.to_pkcs8_pem(LineEnding::LF).unwrap().as_str(),
        "alteredcore/website",
    );
    err_cfg.api_base_url = err_base;
    let err_client = GitHubFeedbackClient::new(err_cfg).unwrap();
    assert!(matches!(
        err_client.create_installation_token().await,
        Err(GitHubError::ApiStatus { status: 401, .. })
    ));
    err_server.abort();
}
