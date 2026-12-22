use std::collections::{BTreeMap, HashMap};
use std::future::Future;
use std::net::IpAddr;
use std::path::PathBuf;
use std::pin::Pin;
use std::str::FromStr;

use axum::Router;
use axum::extract::Query;
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::routing::get;
use serde_json::json;
use tokio::net::TcpListener;

use stack_tools::mirror::api::{
    category_slug, clean_excerpt, extract_head_meta, parse_rss_pub_dates, should_allow_scripts,
};
use stack_tools::mirror::assets::{
    extract_css_plugin_refs, extract_upload_path, resolve_safe_dest, rewrite_plugin_urls_in_html,
    safe_relative_asset_path,
};
use stack_tools::mirror::ssrf::{
    DnsResolver, SsrfPolicy, SystemDnsResolver, is_disallowed_hostname, is_public_ip,
    resolve_safe_url,
};
use stack_tools::{
    MIRROR_VERSION, MirrorConfig, StackToolsError, download_plugin_assets, download_upload_assets,
    fetch_mirror_data,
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

struct MockDns(HashMap<String, Vec<IpAddr>>);

impl DnsResolver for MockDns {
    fn resolve<'a>(
        &'a self,
        host: &'a str,
        _port: u16,
    ) -> Pin<Box<dyn Future<Output = stack_tools::Result<Vec<IpAddr>>> + Send + 'a>> {
        let res = self.0.get(host).cloned().unwrap_or_default();
        Box::pin(async move { Ok(res) })
    }
}

#[test]
fn ssrf_public_ip_and_hostname_checks() {
    let blocked_ips = [
        "0.0.0.0",
        "10.0.0.1",
        "100.64.0.1",
        "127.0.0.1",
        "169.254.169.254",
        "172.16.0.1",
        "172.31.255.254",
        "192.0.0.1",
        "192.0.2.1",
        "192.168.1.1",
        "198.18.0.1",
        "198.51.100.1",
        "203.0.113.1",
        "224.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "::ffff:127.0.0.1",
        "::ffff:169.254.169.254",
        "::ffff:10.0.0.5",
        "64:ff9b::10.0.0.1",
        "100::1",
        "2001:db8::1",
        "fc00::1",
        "fd12:3456::1",
        "fe80::1",
        "fec0::1",
        "ff02::1",
    ];
    for raw in blocked_ips {
        let ip = IpAddr::from_str(raw).unwrap();
        assert!(!is_public_ip(ip), "expected non-public IP {raw} to be blocked");
    }

    let public_ips = [
        "1.1.1.1",
        "8.8.8.8",
        "93.184.216.34",
        "2001:4860:4860::8888",
        "2606:4700:4700::1111",
        "::ffff:93.184.216.34",
    ];
    for raw in public_ips {
        let ip = IpAddr::from_str(raw).unwrap();
        assert!(is_public_ip(ip), "expected public IP {raw} to be allowed");
    }

    for bad_host in [
        "",
        "localhost",
        "sub.localhost",
        "db.local",
        "service.internal",
        "router.home.arpa",
        "mysql",
    ] {
        assert!(
            is_disallowed_hostname(bad_host),
            "expected {bad_host:?} to be disallowed"
        );
    }
    assert!(!is_disallowed_hostname("altered.re"));
    assert!(!is_disallowed_hostname("website-preprod.altered.re"));
}

#[tokio::test]
async fn ssrf_resolve_safe_url_blocks_private_rebinding_and_allows_public() {
    let mut records = HashMap::new();
    records.insert(
        "altered.re".to_string(),
        vec![
            IpAddr::from_str("2606:2800:220:1:248:1893:25c8:1946").unwrap(),
            IpAddr::from_str("93.184.216.34").unwrap(),
        ],
    );
    records.insert(
        "dual-rebind.example".to_string(),
        vec![
            IpAddr::from_str("93.184.216.34").unwrap(),
            IpAddr::from_str("127.0.0.1").unwrap(),
        ],
    );
    records.insert("empty.example".to_string(), vec![]);
    let dns = MockDns(records);
    let strict = SsrfPolicy::default();

    // Valid public host succeeds with IPv4 ordered first.
    let ok = resolve_safe_url("https://altered.re", &strict, &dns)
        .await
        .unwrap();
    assert_eq!(ok.host, "altered.re");
    assert_eq!(ok.port, 443);
    assert_eq!(ok.addrs.len(), 2);
    assert!(ok.addrs[0].is_ipv4());
    assert!(ok.addrs[1].is_ipv6());

    // Blocked targets under strict policy.
    for blocked in [
        "file:///etc/passwd",
        "ftp://altered.re",
        "https://user:pass@altered.re",
        "https://altered.re:8443",
        "http://127.0.0.1",
        "http://169.254.169.254/latest/meta-data/",
        "http://[::1]",
        "http://localhost",
        "https://dual-rebind.example",
        "https://empty.example",
    ] {
        let err = resolve_safe_url(blocked, &strict, &dns).await.unwrap_err();
        assert!(
            matches!(err, StackToolsError::SsrfBlocked { .. }),
            "expected SsrfBlocked for {blocked:?}, got {err:?}"
        );
    }
}

#[test]
fn path_traversal_and_asset_guards() {
    assert_eq!(
        safe_relative_asset_path("uploads/news/hero.webp", "uploads/").as_deref(),
        Some("uploads/news/hero.webp")
    );
    assert_eq!(
        safe_relative_asset_path("/uploads/2026/a%20b.PNG", "uploads/").as_deref(),
        Some("uploads/2026/a b.PNG")
    );
    assert_eq!(
        safe_relative_asset_path("plugins/rules/assets/style.css", "plugins/").as_deref(),
        Some("plugins/rules/assets/style.css")
    );

    for evil in [
        "",
        "uploads/../config.php",
        "uploads/%2e%2e/secret.png",
        "uploads/%252e%252e/secret.png",
        "uploads/a\\b.png",
        "uploads/a\0b.png",
        "uploads/a\nb.png",
        "uploads/.htaccess",
        "uploads/.hidden/logo.png",
        "uploads/shell.php",
        "uploads/noext",
        "other/logo.png",
        "uploads//double.png",
    ] {
        assert_eq!(
            safe_relative_asset_path(evil, "uploads/"),
            None,
            "expected {evil:?} to be rejected"
        );
    }

    let root = tempfile::tempdir().unwrap();
    let uploads = root.path().join("uploads");
    let dest = resolve_safe_dest(root.path(), &uploads, "2026/banner.png", true).unwrap();
    assert!(dest.ends_with(PathBuf::from("uploads").join("2026").join("banner.png")));

    // Rejects escape attempts and dotfiles.
    assert!(resolve_safe_dest(root.path(), &uploads, "../outside.png", true).is_none());
    assert!(resolve_safe_dest(root.path(), &uploads, ".env", true).is_none());
    assert!(resolve_safe_dest(root.path(), &uploads, "sub/.secret.png", true).is_none());

    // Rejects base_dir outside root.
    let outside = tempfile::tempdir().unwrap();
    assert!(resolve_safe_dest(root.path(), outside.path(), "a.png", true).is_none());

    // CSS url() extraction & HTML plugin URL rewriting.
    let css = r#"
        body { background: url("bg.png?v=1"); }
        .icon { background: url('/plugins/rules/icons/star.svg#top'); }
        .skip1 { background: url(data:image/png;base64,AAA); }
        .skip2 { background: url(https://cdn.example/a.png); }
        .evil { background: url(../../etc/passwd.png); }
    "#;
    let refs = extract_css_plugin_refs(css, "plugins/rules/assets/style.css");
    assert_eq!(
        refs,
        vec![
            "plugins/rules/assets/bg.png".to_string(),
            "plugins/rules/icons/star.svg".to_string(),
        ]
    );
    assert_eq!(
        rewrite_plugin_urls_in_html(
            r#"<link href="https://altered.re/plugins/rules/a.css"><img src="/plugins/rules/b.png">"#,
            "https://altered.re"
        ),
        r#"<link href="/uploads/_mirror/plugins/rules/a.css"><img src="/uploads/_mirror/plugins/rules/b.png">"#
    );
    assert_eq!(
        extract_upload_path("https://altered.re/uploads/logo.png?v=2", "https://altered.re")
            .as_deref(),
        Some("uploads/logo.png")
    );
}

#[test]
fn html_meta_rss_dates_excerpts_and_script_policy() {
    let html = r#"<html><head>
        <meta name="description" content="Altered &amp; Community">
        <meta content="altered, tcg" name="keywords">
        <meta name="author" content="Re:Union">
        <meta name="twitter:site" content="@alteredre">
        <meta property="og:image" content="https://altered.re/uploads/og.png">
    </head></html>"#;
    let mut settings = BTreeMap::new();
    extract_head_meta(html, "en", "https://altered.re", &mut settings);
    assert_eq!(
        settings.get("meta_description_en").map(String::as_str),
        Some("Altered & Community")
    );
    assert_eq!(settings.get("meta_keywords").map(String::as_str), Some("altered, tcg"));
    assert_eq!(settings.get("meta_author").map(String::as_str), Some("Re:Union"));
    assert_eq!(settings.get("twitter_handle").map(String::as_str), Some("@alteredre"));
    assert_eq!(settings.get("og_image").map(String::as_str), Some("uploads/og.png"));

    let rss = r#"<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
        <item>
            <link>https://altered.re/pages/news-detail?slug=season-1&amp;lang=en</link>
            <pubDate>Tue, 15 Sep 2026 14:30:00 +0000</pubDate>
        </item>
    </channel></rss>"#;
    let dates = parse_rss_pub_dates(rss);
    assert_eq!(
        dates.get("season-1").map(String::as_str),
        Some("2026-09-15 14:30:00")
    );
    // XXE guard rejects DOCTYPE/ENTITY payloads.
    let xxe = r#"<!DOCTYPE foo [<!ENTITY xxe "bad">]><rss><channel><item><link>?slug=a</link><pubDate>Tue, 15 Sep 2026 14:30:00 +0000</pubDate></item></channel></rss>"#;
    assert!(parse_rss_pub_dates(xxe).is_empty());

    assert_eq!(clean_excerpt("Hello world…").as_deref(), Some("Hello world"));
    assert_eq!(clean_excerpt("Hello world...").as_deref(), Some("Hello world"));
    assert_eq!(clean_excerpt("..."), None);
    assert_eq!(category_slug("Patch Notes & Lore!", 3), "patch-notes-lore-3");

    assert!(!should_allow_scripts("privacy", Some(true), "<script>alert(1)</script>", ""));
    assert!(should_allow_scripts("rules", Some(true), "<p>hi</p>", ""));
    assert!(should_allow_scripts("rules", None, "<script>console.log(1)</script>", ""));
    assert!(!should_allow_scripts("faq", None, "<p>plain</p>", "<p>simple</p>"));
}

async fn spawn_mock_prod_site() -> String {
    let app = Router::new()
        .route(
            "/",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let lang = q.get("lang").map(String::as_str).unwrap_or("en");
                let desc = if lang == "fr" {
                    "Site Altered FR"
                } else {
                    "Altered Site EN"
                };
                format!(
                    r#"<!doctype html><html><head>
                        <meta name="description" content="{desc}">
                        <meta name="keywords" content="altered,tcg">
                        <meta property="og:image" content="/uploads/og.png">
                    </head><body></body></html>"#
                )
            }),
        )
        .route(
            "/api/v1/site/bootstrap",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let fr = q.get("lang").map(String::as_str) == Some("fr");
                axum::Json(json!({
                    "version": 1,
                    "logoPath": "/uploads/logo.png",
                    "nav": [
                        {
                            "label": if fr { "Cartes" } else { "Cards" },
                            "url": "/pages/cards",
                            "children": [
                                { "label": "FAQ", "url": "/pages/faq" },
                                { "label": "Rules", "url": "/pages/rules" }
                            ]
                        }
                    ],
                    "sidebar": [
                        {
                            "label": if fr { "Commencer" } else { "Start Here" },
                            "url": "#",
                            "icon": "",
                            "isSectionHeader": true,
                            "isSeparator": false,
                            "isBlank": false
                        },
                        {
                            "label": "Roadmap",
                            "url": "/pages/roadmap",
                            "icon": "link",
                            "isSectionHeader": false,
                            "isSeparator": false,
                            "isBlank": false
                        }
                    ],
                    "footer": {
                        "columns": [
                            {
                                "title": if fr { "À propos" } else { "About" },
                                "content": if fr { "Association" } else { "Community" },
                                "links": [
                                    { "label": "News", "url": "/pages/news", "icon": "newspaper" }
                                ]
                            }
                        ]
                    }
                }))
            }),
        )
        .route(
            "/api/v1/site/home",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let fr = q.get("lang").map(String::as_str) == Some("fr");
                axum::Json(json!({
                    "banner": {
                        "title": if fr { "Bienvenue" } else { "Welcome" },
                        "subtitle": if fr { "Sous-titre" } else { "Subtitle" },
                        "btnLabel": if fr { "Explorer" } else { "Explore" },
                        "btnUrl": "/pages/cards",
                        "bgImageUrl": "/uploads/banner.jpg"
                    },
                    "contentHtml": if fr {
                        "<p>Accueil <a href=\"/pages/faq\">FAQ</a></p>"
                    } else {
                        "<p>Home <a href=\"/pages/faq\">FAQ</a></p>"
                    }
                }))
            }),
        )
        .route(
            "/api/v1/site/news",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let fr = q.get("lang").map(String::as_str) == Some("fr");
                let page = q.get("page").map(String::as_str).unwrap_or("1");
                if page == "1" {
                    axum::Json(json!({
                        "totalPages": 2,
                        "categories": [
                            { "id": 1, "name": if fr { "Actualités" } else { "News" } }
                        ],
                        "items": [
                            {
                                "slug": "launch-day",
                                "excerpt": if fr { "Lancement…" } else { "Launch…" }
                            }
                        ]
                    }))
                } else {
                    axum::Json(json!({
                        "totalPages": 2,
                        "items": [
                            {
                                "slug": "patch-2",
                                "excerpt": if fr { "Notes..." } else { "Patch..." }
                            }
                        ]
                    }))
                }
            }),
        )
        .route(
            "/api/v1/site/news-detail",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let slug = q.get("slug").map(String::as_str).unwrap_or("");
                let fr = q.get("lang").map(String::as_str) == Some("fr");
                match slug {
                    "launch-day" => axum::Json(json!({
                        "title": if fr { "Jour de lancement" } else { "Launch Day" },
                        "contentHtml": r#"<p><img src="/uploads/inline.webp"><a href="/pages/balance-notes">Balance</a></p>"#,
                        "categoryId": 1,
                        "imageUrl": "/uploads/news-1.png",
                        "youtubeEmbedUrl": "https://www.youtube-nocookie.com/embed/abc",
                        "dateIso": "2026-08-01T10:00:00Z"
                    }))
                    .into_response(),
                    "patch-2" => axum::Json(json!({
                        "title": if fr { "Patch 2" } else { "Patch 2 EN" },
                        "contentHtml": "<p>Patch details</p>",
                        "categoryId": 99,
                        "dateIso": "2026-09-20T08:15:00Z"
                    }))
                    .into_response(),
                    _ => StatusCode::NOT_FOUND.into_response(),
                }
            }),
        )
        .route(
            "/pages/rss",
            get(|| async {
                r#"<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
                    <item>
                        <link>https://altered.re/pages/news-detail?slug=launch-day</link>
                        <pubDate>Mon, 10 Aug 2026 12:00:00 +0000</pubDate>
                    </item>
                </channel></rss>"#
            }),
        )
        .route(
            "/api/v1/site/page",
            get(|Query(q): Query<HashMap<String, String>>| async move {
                let slug = q.get("slug").map(String::as_str).unwrap_or("");
                let fr = q.get("lang").map(String::as_str) == Some("fr");
                match slug {
                    "privacy" => axum::Json(json!({
                        "type": "content",
                        "title": "Privacy",
                        "contentHtml": if fr { "<p>Confidentialité</p>" } else { "<p>Privacy policy</p>" }
                    }))
                    .into_response(),
                    "faq" => axum::Json(json!({
                        "type": "content",
                        "title": "FAQ",
                        "contentHtml": r#"<p>Questions</p><img src="/uploads/../secret.php">"#,
                        "allowScripts": false
                    }))
                    .into_response(),
                    "rules" => axum::Json(json!({
                        "type": "content",
                        "title": if fr { "Règles" } else { "Rules" },
                        "contentHtml": r#"<link rel="stylesheet" href="/plugins/rules/style.css"><script>window.x=1;</script>"#,
                        "allowScripts": true
                    }))
                    .into_response(),
                    "roadmap" => axum::Json(json!({
                        "type": "content",
                        "title": "Roadmap",
                        "contentHtml": r#"<p>Q4</p><link rel="stylesheet" href="/plugins/rules/style.css">"#
                    }))
                    .into_response(),
                    "balance-notes" => axum::Json(json!({
                        "type": "content",
                        "title": "Balance Notes",
                        "contentHtml": "<p>Balanced</p>"
                    }))
                    .into_response(),
                    _ => StatusCode::NOT_FOUND.into_response(),
                }
            }),
        )
        .route("/uploads/logo.png", get(|| async { b"PNG_LOGO".as_slice() }))
        .route("/uploads/og.png", get(|| async { b"PNG_OG".as_slice() }))
        .route("/uploads/banner.jpg", get(|| async { b"JPG_BANNER".as_slice() }))
        .route("/uploads/news-1.png", get(|| async { b"PNG_NEWS1".as_slice() }))
        .route("/uploads/inline.webp", get(|| async { b"WEBP_INLINE".as_slice() }))
        .route(
            "/plugins/rules/style.css",
            get(|| async {
                r#".hero { background: url("bg.png"); background-image: url('/plugins/rules/icon.svg'); } .bad { background: url('../escape.png'); }"#
            }),
        )
        .route("/plugins/rules/bg.png", get(|| async { b"PNG_BG".as_slice() }))
        .route("/plugins/rules/icon.svg", get(|| async { b"<svg/>".as_slice() }));

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    format!("http://{addr}")
}

#[tokio::test]
async fn mirror_prod_end_to_end_loopback_pipeline_and_ssrf_enforcement() {
    assert_eq!(MIRROR_VERSION, "2");
    let source = spawn_mock_prod_site().await;
    let temp = tempfile::tempdir().unwrap();

    // 1. Default strict SSRF policy blocks loopback mock source.
    let strict_cfg = MirrorConfig::new(&source, "dev_", temp.path());
    let blocked = fetch_mirror_data(&strict_cfg, &[], &SystemDnsResolver)
        .await
        .unwrap_err();
    assert!(matches!(blocked, StackToolsError::SsrfBlocked { .. }));

    // 2. With explicit test loopback policy, full API + plugin + upload pipeline succeeds.
    let mut cfg = MirrorConfig::new(&source, "dev_", temp.path());
    cfg.ssrf_policy = SsrfPolicy::allow_loopback_for_tests();
    let manifest = repo_root().join("includes/features-manifest.json");
    if manifest.is_file() {
        cfg.features_manifest_path = Some(manifest);
    }

    let (client, mut data) = fetch_mirror_data(&cfg, &[], &SystemDnsResolver)
        .await
        .unwrap();

    assert_eq!(
        data.settings.get("meta_description_en").map(String::as_str),
        Some("Altered Site EN")
    );
    assert_eq!(
        data.settings.get("meta_description_fr").map(String::as_str),
        Some("Site Altered FR")
    );
    assert_eq!(
        data.settings.get("logo_path").map(String::as_str),
        Some("uploads/logo.png")
    );
    assert_eq!(
        data.settings.get("og_image").map(String::as_str),
        Some("uploads/og.png")
    );
    assert_eq!(
        data.settings.get("privacy_content_fr").map(String::as_str),
        Some("<p>Confidentialité</p>")
    );

    let banner = data.banner.as_ref().expect("banner present");
    assert_eq!(banner.title_en, "Welcome");
    assert_eq!(banner.title_fr, "Bienvenue");
    assert_eq!(banner.bg_image.as_deref(), Some("uploads/banner.jpg"));

    assert_eq!(data.sidebar.len(), 2);
    assert!(data.sidebar[0].is_section_header);
    assert_eq!(data.footer_links.len(), 1);

    // 2 news articles across 2 pages; category 99 auto-created as hidden fallback.
    assert_eq!(data.news.len(), 2);
    assert_eq!(data.news["launch-day"].published_at, "2026-08-10 12:00:00");
    assert_eq!(data.news["patch-2"].published_at, "2026-09-20 08:15:00");
    assert!(data.categories.contains_key(&1));
    assert!(data.categories.get(&99).is_some_and(|c| c.is_hidden));

    // Discovered content pages exclude SPA/feature slugs (`cards`, `news`, `privacy`, `rules`).
    let page_keys: Vec<&str> = data.pages.keys().map(String::as_str).collect();
    assert_eq!(page_keys, vec!["balance-notes", "faq", "roadmap"]);
    assert_eq!(data.pages["faq"].allow_scripts, Some(false));

    // Download plugin assets & verify CSS + HTML rewriting.
    let plugins_got = download_plugin_assets(&client, &cfg, &mut data)
        .await
        .unwrap();
    assert_eq!(plugins_got, 3); // style.css, bg.png, icon.svg (escape.png rejected!)
    let css_on_disk =
        std::fs::read_to_string(temp.path().join("uploads/_mirror/plugins/rules/style.css"))
            .unwrap();
    assert!(css_on_disk.contains("/uploads/_mirror/plugins/rules/icon.svg"));
    assert!(
        temp.path()
            .join("uploads/_mirror/plugins/rules/bg.png")
            .is_file()
    );
    assert!(
        data.pages["roadmap"]
            .content_en
            .contains("/uploads/_mirror/plugins/rules/style.css")
    );

    // Download upload assets & verify traversal blocked + idempotent skip on 2nd run.
    let (got, skipped) = download_upload_assets(&client, &cfg, &data).await.unwrap();
    assert_eq!(got, 5); // logo.png, og.png, banner.jpg, news-1.png, inline.webp
    assert_eq!(skipped, 0);
    assert!(temp.path().join("uploads/logo.png").is_file());
    assert!(temp.path().join("uploads/og.png").is_file());
    assert!(temp.path().join("uploads/banner.jpg").is_file());
    assert!(temp.path().join("uploads/news-1.png").is_file());
    assert!(temp.path().join("uploads/inline.webp").is_file());
    assert!(!temp.path().join("secret.php").exists());

    let (got2, skipped2) = download_upload_assets(&client, &cfg, &data).await.unwrap();
    assert_eq!(got2, 0);
    assert_eq!(skipped2, 5);
}
