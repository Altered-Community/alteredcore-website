use std::net::IpAddr;
use std::time::Duration;

use chrono::{TimeZone, Utc};
use integrations::error::RssError;
use integrations::rss::{
    OutboundRssChannel, OutboundRssLang, OutboundRssNewsItem, RssFetcher, RssFetcherConfig,
    RssFieldMapping, build_outbound_rss_xml, compute_failed_backoff_minutes, escape_xml_text,
    is_valid_map_field, parse_feed_xml, rss_guid_hash, rss_is_public_ip, rss_resolve_safe_url,
    rss_sanitize_item_url,
};
use integrations::safe_url::{BoxDnsFuture, DnsResolver};
use reqwest::Client;
use reqwest::redirect::Policy;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

struct StaticDns(Vec<IpAddr>);

impl DnsResolver for StaticDns {
    fn resolve<'a>(&'a self, _host: &'a str, _port: u16) -> BoxDnsFuture<'a> {
        let ips = self.0.clone();
        Box::pin(async move { ips })
    }
}

#[test]
fn parses_rss2_and_atom_feeds_with_media_enclosure_content_and_md5_guid_hash() {
    let now = Utc.with_ymd_and_hms(2026, 6, 15, 12, 0, 0).unwrap();

    let rss_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"
     xmlns:media="http://search.yahoo.com/mrss/"
     xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Altered News</title>
    <item>
      <guid>guid-post-1</guid>
      <title>New Set Revealed</title>
      <link>https://example.com/posts/1</link>
      <description><![CDATA[<p>Hello &amp; <b>welcome</b> to Altered!</p>]]></description>
      <pubDate>Mon, 08 Jun 2026 19:00:00 +0000</pubDate>
      <media:thumbnail url="https://cdn.example.com/thumb1.jpg"/>
    </item>
    <item>
      <guid>guid-post-2</guid>
      <title>Evil Link Item</title>
      <link>javascript:alert(1)</link>
      <description>Plain summary</description>
      <media:thumbnail url="data:text/html,hi"/>
    </item>
  </channel>
</rss>"#;

    let mapping = RssFieldMapping {
        map_image: "media:thumbnail".to_string(),
        ..Default::default()
    };
    let items = parse_feed_xml(rss_xml, &mapping, now).unwrap();
    assert_eq!(items.len(), 2);

    assert_eq!(items[0].guid, "guid-post-1");
    assert_eq!(items[0].guid_hash, rss_guid_hash("guid-post-1"));
    assert_eq!(items[0].guid_hash.len(), 32);
    assert_eq!(items[0].title, "New Set Revealed");
    assert_eq!(items[0].link, "https://example.com/posts/1");
    assert_eq!(
        items[0].description.as_deref(),
        Some("Hello & welcome to Altered!")
    );
    assert_eq!(
        items[0].image.as_deref(),
        Some("https://cdn.example.com/thumb1.jpg")
    );
    assert_eq!(items[0].published_at_mysql, "2026-06-08 19:00:00");

    // RAA-024: javascript: link and data: image stripped to empty / None
    assert_eq!(items[1].link, "");
    assert_eq!(items[1].image, None);
    assert_eq!(items[1].published_at, now);

    // content:encoded <img src> extraction
    let wp_xml = r#"<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel><item>
    <guid>wp-1</guid>
    <title>WP Post</title>
    <link>https://blog.example.com/wp-1</link>
    <content:encoded><![CDATA[<div><img class="hero" src="https://blog.example.com/img.png" alt="x"/></div>]]></content:encoded>
  </item></channel>
</rss>"#;
    let wp_map = RssFieldMapping {
        map_image: "content:encoded".to_string(),
        ..Default::default()
    };
    let wp_items = parse_feed_xml(wp_xml, &wp_map, now).unwrap();
    assert_eq!(
        wp_items[0].image.as_deref(),
        Some("https://blog.example.com/img.png")
    );

    // Atom feed with <link rel="alternate" href="..."/> and <enclosure>
    let atom_xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Community Blog</title>
  <entry>
    <id>tag:example.com,2026:entry-7</id>
    <title>Atom Entry</title>
    <link rel="self" href="https://example.com/atom/7"/>
    <link rel="alternate" href="https://example.com/articles/7"/>
    <summary>Atom &lt;b&gt;summary&lt;/b&gt;</summary>
    <updated>2026-06-10T14:30:00Z</updated>
    <enclosure url="https://example.com/cover.webp"/>
  </entry>
</feed>"#;
    let atom_map = RssFieldMapping {
        map_title: "title".to_string(),
        map_link: "link".to_string(),
        map_description: "summary".to_string(),
        map_image: "enclosure".to_string(),
        map_date: "updated".to_string(),
    };
    let atom_items = parse_feed_xml(atom_xml, &atom_map, now).unwrap();
    assert_eq!(atom_items.len(), 1);
    assert_eq!(atom_items[0].guid, "tag:example.com,2026:entry-7");
    assert_eq!(atom_items[0].link, "https://example.com/articles/7");
    assert_eq!(atom_items[0].description.as_deref(), Some("Atom summary"));
    assert_eq!(
        atom_items[0].image.as_deref(),
        Some("https://example.com/cover.webp")
    );
    assert_eq!(atom_items[0].published_at_mysql, "2026-06-10 14:30:00");
}

#[tokio::test]
async fn enforces_xxe_xpath_ssrf_url_and_backoff_security_regressions() {
    let now = Utc::now();
    let xxe = r#"<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss><channel></channel></rss>"#;
    assert!(matches!(
        parse_feed_xml(xxe, &RssFieldMapping::default(), now),
        Err(RssError::DisallowedXmlDeclaration)
    ));

    // RAA-043: XPath injection selectors rejected
    assert!(is_valid_map_field("media:thumbnail"));
    assert!(is_valid_map_field("content:encoded"));
    assert!(!is_valid_map_field("media:thumbnail | //title"));
    assert!(!is_valid_map_field("title[1]"));

    let rss_sample = r#"<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><item><guid>1</guid><title>Hi</title><link>https://example.com/1</link><media:thumbnail url="https://img.example/a.jpg"/></item></channel></rss>"#;
    let bad_map = RssFieldMapping {
        map_title: "title[1]".to_string(),
        map_image: "media:thumbnail | //title".to_string(),
        ..RssFieldMapping::default()
    };
    let parsed = parse_feed_xml(rss_sample, &bad_map, now).unwrap();
    assert_eq!(parsed[0].title, "");
    assert_eq!(parsed[0].image, None);

    // RAA-024 item URL checks
    assert_eq!(
        rss_sanitize_item_url(Some("https://example.com/post")).as_deref(),
        Some("https://example.com/post")
    );
    assert_eq!(rss_sanitize_item_url(Some("javascript:alert(1)")), None);
    assert_eq!(rss_sanitize_item_url(Some("data:text/html,hi")), None);

    // RAA-004 SSRF IP & URL checks
    assert!(rss_is_public_ip("93.184.216.34"));
    assert!(!rss_is_public_ip("127.0.0.1"));
    assert!(!rss_is_public_ip("169.254.169.254"));
    assert!(!rss_is_public_ip("::ffff:100.64.0.1"));

    let public_dns = StaticDns(vec!["93.184.216.34".parse().unwrap()]);
    assert!(rss_resolve_safe_url("http://localhost/feed.xml", &public_dns).await.is_none());
    assert!(rss_resolve_safe_url("https://example.com:8080/feed.xml", &public_dns).await.is_none());
    assert!(rss_resolve_safe_url("https://feeds.example.com/rss.xml", &public_dns).await.is_some());

    let fetcher = RssFetcher::default();
    assert!(matches!(
        fetcher
            .fetch_raw_with_resolver("http://169.254.169.254/latest/meta-data/", &public_dns)
            .await,
        Err(RssError::UnsafeUrl(_))
    ));

    // RAA-008 backoff math
    assert_eq!(compute_failed_backoff_minutes(60), 55);
    assert_eq!(compute_failed_backoff_minutes(30), 25);
    assert_eq!(compute_failed_backoff_minutes(3), 0);
}

#[tokio::test]
async fn rss_fetcher_enforces_byte_cap_and_no_redirect_against_loopback() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();

    let server = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut buf = [0u8; 2048];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let path = req
                    .lines()
                    .next()
                    .and_then(|l| l.split_whitespace().nth(1))
                    .unwrap_or("/");
                let resp = match path {
                    "/big" => {
                        let body = "x".repeat(4096);
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                    }
                    "/redir" => {
                        "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1/ok\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                            .to_string()
                    }
                    _ => {
                        let body = "<rss version=\"2.0\"><channel><item><guid>1</guid><title>OK</title></item></channel></rss>";
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/rss+xml\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        )
                    }
                };
                let _ = socket.write_all(resp.as_bytes()).await;
            });
        }
    });

    let fetcher = RssFetcher::new(RssFetcherConfig {
        max_bytes: 512,
        timeout: Duration::from_secs(5),
        ..RssFetcherConfig::default()
    });
    let client = Client::builder().redirect(Policy::none()).build().unwrap();

    let ok_xml = fetcher
        .send_capped_get(&client, &format!("http://{addr}/ok"))
        .await
        .unwrap();
    let parsed = parse_feed_xml(&ok_xml, &RssFieldMapping::default(), Utc::now()).unwrap();
    assert_eq!(parsed.len(), 1);
    assert_eq!(parsed[0].title, "OK");

    assert!(matches!(
        fetcher
            .send_capped_get(&client, &format!("http://{addr}/big"))
            .await,
        Err(RssError::ResponseTooLarge { max_bytes: 512 })
    ));
    assert!(matches!(
        fetcher
            .send_capped_get(&client, &format!("http://{addr}/redir"))
            .await,
        Err(RssError::HttpStatus(302))
    ));

    server.abort();
}

#[test]
fn outbound_rss_builder_matches_pages_rss_php_and_round_trips() {
    assert_eq!(
        escape_xml_text("A & B <'test'>\x00\x0B\"ok\""),
        "A &amp; B &lt;&apos;test&apos;&gt;&quot;ok&quot;"
    );

    let build_date = Utc.with_ymd_and_hms(2026, 6, 15, 10, 0, 0).unwrap();
    let pub_date = Utc.with_ymd_and_hms(2026, 6, 12, 18, 30, 0).unwrap();
    let long_body = format!("<p>{}</p>", "a".repeat(310));

    let channel = OutboundRssChannel {
        site_url: "https://alteredcore.org/".to_string(),
        site_name: "AlteredCore".to_string(),
        lang: OutboundRssLang::from_query(Some("fr")),
        build_date,
    };

    let items = vec![
        OutboundRssNewsItem {
            slug: "patch notes & more".to_string(),
            title: "Mise à jour <v2>".to_string(),
            excerpt: Some(String::new()),
            content_html: Some(long_body),
            image: Some("uploads/news/banner.jpg".to_string()),
            published_at: Some(pub_date),
            created_at: None,
            category_name: Some("Actualités".to_string()),
        },
        OutboundRssNewsItem {
            slug: "world-championship".to_string(),
            title: "Worlds 2026".to_string(),
            excerpt: Some("Short summary".to_string()),
            content_html: None,
            image: Some("https://cdn.alteredcore.org/worlds.png".to_string()),
            published_at: None,
            created_at: Some(pub_date),
            category_name: None,
        },
    ];

    let xml = build_outbound_rss_xml(&channel, &items);
    assert!(xml.starts_with("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"));
    assert!(xml.contains("xmlns:media=\"http://search.yahoo.com/mrss/\""));
    assert!(xml.contains("<language>fr-FR</language>"));
    assert!(xml.contains("<description>Les dernières actualités de AlteredCore</description>"));
    assert!(xml.contains(
        "<atom:link href=\"https://alteredcore.org/pages/rss?lang=fr\" rel=\"self\" type=\"application/rss+xml\"/>"
    ));
    assert!(xml.contains("<title>Mise à jour &lt;v2&gt;</title>"));
    assert!(xml.contains(
        "<link>https://alteredcore.org/pages/news-detail?slug=patch%20notes%20%26%20more</link>"
    ));
    assert!(xml.contains(&format!("<description>{}…</description>", "a".repeat(300))));
    assert!(xml.contains("<category>Actualités</category>"));
    assert!(xml.contains(
        "<media:content url=\"https://alteredcore.org/uploads/news/banner.jpg\" medium=\"image\"/>"
    ));
    assert!(xml.contains(
        "<media:content url=\"https://cdn.alteredcore.org/worlds.png\" medium=\"image\"/>"
    ));

    // Round-trip our generated XML through our inbound RSS 2.0 + MRSS parser!
    let map = RssFieldMapping {
        map_image: "media:content".to_string(),
        ..Default::default()
    };
    let parsed = parse_feed_xml(&xml, &map, build_date).unwrap();
    assert_eq!(parsed.len(), 2);
    assert_eq!(parsed[0].title, "Mise à jour <v2>");
    assert_eq!(
        parsed[0].image.as_deref(),
        Some("https://alteredcore.org/uploads/news/banner.jpg")
    );
    assert_eq!(parsed[1].description.as_deref(), Some("Short summary"));
    assert_eq!(
        parsed[1].image.as_deref(),
        Some("https://cdn.alteredcore.org/worlds.png")
    );
}
