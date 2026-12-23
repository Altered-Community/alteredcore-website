use content_html::{
    NewsletterArticle, NewsletterBuildRequest, NewsletterConfig, NewsletterLang,
    NewsletterLatestItem, NewsletterPalette, build_bilingual_newsletter, build_newsletter_email,
    ds_token, format_newsletter_date, render_newsletter_content,
};

#[test]
fn newsletter_matches_raa_006_go_template_and_xss_security_regressions() {
    let mut config = NewsletterConfig::new("https://altered.re", "Site {{ .Campaign.UUID }}");
    config.tagline_en = "Tag {{ .Subscriber.Email }}".to_string();
    config.tagline_fr = "Slogan {{ .Subscriber.Email }}".to_string();
    config.copyright_year = Some(2026);

    let article = NewsletterArticle {
        id: 1,
        slug: Some("hello".to_string()),
        title_en: "Title {{ .TitleInj }}".to_string(),
        title_fr: None,
        excerpt_en: Some("Excerpt {{ .ExInj }}".to_string()),
        excerpt_fr: None,
        content_en: concat!(
            r#"<p onclick="evil()">Body {{ .BodyInj }}</p>"#,
            r#"[btn url="javascript:alert(1)" text="No"]"#,
            r#"[btn url="https://altered.re" text="Go {{ .Btn }}"]"#,
            r#"<a href="javascript:alert(1)">bad</a>"#,
            r#"<img src="javascript:alert(1)">"#,
            r#"<iframe src="javascript:alert(1)"></iframe>"#,
            r#"<svg><script>x()</script></svg>"#,
            r#"<object data="x"></object>"#,
            r#"<embed src="x"></embed>"#,
        )
        .to_string(),
        content_fr: None,
        image: None,
        youtube_url: None,
    };

    let latest = vec![NewsletterLatestItem {
        id: 99,
        slug: Some("other".to_string()),
        title_en: "Other {{ .Token }}".to_string(),
        title_fr: None,
        category_en: Some("Cat {{ .Secret }}".to_string()),
        category_fr: None,
        image: None,
        youtube_url: None,
        published_at: Some("2026-01-02".to_string()),
        created_at: Some("2026-01-02".to_string()),
    }];

    let req = NewsletterBuildRequest {
        article,
        latest,
        lang: NewsletterLang::En,
        preview: false,
    };

    let html = build_newsletter_email(&req, &config).expect("render email");

    for marker in [
        ".TitleInj",
        ".ExInj",
        ".BodyInj",
        ".Subscriber.Email",
        ".Campaign.UUID",
        ".Token",
        ".Secret",
        ".Btn",
    ] {
        assert!(
            html.contains(&format!("{{{{ \"{{{{\" }}}} {marker}")),
            "Go template delimiter must be escaped for {marker}"
        );
    }

    // [btn] Go template escaping is NOT double-applied
    assert!(!html.contains("{{ \"{{\" }} \"{{ \"{{\" }}\""));

    // Listmonk built-in tags preserved when preview=false
    assert!(html.contains("{{ UnsubscribeURL }}"));
    assert!(html.contains("{{ TrackView }}"));

    // Dangerous markup/URIs stripped
    let lower = html.to_ascii_lowercase();
    assert!(!lower.contains("onclick="));
    assert!(!lower.contains("<svg"));
    assert!(!lower.contains("<object"));
    assert!(!lower.contains("<embed"));
    assert!(!lower.contains("javascript:"));
    assert!(!lower.contains("<iframe"));
}

#[test]
fn bilingual_fr_and_en_rendering_preview_and_fallbacks() {
    let mut config = NewsletterConfig::new("https://altered.re", "Altered Re:Union");
    config.tagline_en = "Community Hub".to_string();
    config.tagline_fr = "Hub Communautaire".to_string();
    config.logo_path = Some("uploads/logo.png".to_string());
    config.copyright_year = Some(2026);

    let article = NewsletterArticle {
        id: 42,
        slug: Some("season-2".to_string()),
        title_en: "Season 2 Launch".to_string(),
        title_fr: Some("Lancement Saison 2".to_string()),
        excerpt_en: Some("Welcome to season 2".to_string()),
        excerpt_fr: None, // must NOT fall back to excerpt_en
        content_en: r#"<p class="lead">Read <a href="/pages/cards" target="_blank">cards</a>.</p>[section-title text="Highlights"][card ref="ALT_CORE_B_AX_01_C" lang="en"]"#.to_string(),
        content_fr: Some(r#"<p>Voir les <a href="/pages/cards">cartes</a>.</p>"#.to_string()),
        image: Some("uploads/news/hero.webp".to_string()),
        youtube_url: None,
    };

    let latest = vec![NewsletterLatestItem {
        id: 10,
        slug: None,
        title_en: "Patch Notes".to_string(),
        title_fr: Some("Notes de patch".to_string()),
        category_en: Some("Update".to_string()),
        category_fr: Some("Mise à jour".to_string()),
        image: None,
        youtube_url: Some("https://youtu.be/dQw4w9WgXcQ".to_string()),
        published_at: Some("2026-08-15 10:30:00".to_string()),
        created_at: None,
    }];

    let bundle = build_bilingual_newsletter(&article, &latest, true, &config).expect("bilingual");

    // French email checks
    assert_eq!(bundle.fr.lang, NewsletterLang::Fr);
    assert_eq!(bundle.fr.subject, "Lancement Saison 2");
    assert!(bundle.fr.html.contains(r#"lang="fr""#));
    assert!(bundle.fr.html.contains("Lire sur le site"));
    assert!(bundle.fr.html.contains("Dernières actus"));
    assert!(bundle.fr.html.contains("Tout voir"));
    assert!(bundle.fr.html.contains("Lire la suite"));
    assert!(bundle.fr.html.contains("Événements"));
    assert!(bundle.fr.html.contains("Confidentialité"));
    assert!(bundle.fr.html.contains("Se désinscrire"));
    assert!(bundle.fr.html.contains("15 août 2026"));
    assert!(bundle.fr.html.contains("Hub Communautaire"));
    assert!(bundle.fr.html.contains("https://altered.re/pages/news-detail?slug=season-2&amp;lang=fr"));
    assert!(bundle.fr.html.contains("https://altered.re/pages/news-detail?id=10&amp;lang=fr"));
    assert!(bundle.fr.html.contains("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg"));
    assert!(bundle.fr.html.contains("https://altered.re/uploads/logo.png"));
    assert!(bundle.fr.html.contains("https://altered.re/uploads/news/hero.webp"));
    // Preview mode replaces Listmonk tags
    assert!(!bundle.fr.html.contains("{{ UnsubscribeURL }}"));
    assert!(!bundle.fr.html.contains("{{ TrackView }}"));
    // Empty excerpt_fr omits preheader div
    assert!(!bundle.fr.html.contains("mso-hide:all"));

    // English email checks
    assert_eq!(bundle.en.lang, NewsletterLang::En);
    assert_eq!(bundle.en.subject, "Season 2 Launch");
    assert!(bundle.en.html.contains(r#"lang="en""#));
    assert!(bundle.en.html.contains("Read on the website"));
    assert!(bundle.en.html.contains("Latest news"));
    assert!(bundle.en.html.contains("Aug 15, 2026"));
    assert!(bundle.en.html.contains("Welcome to season 2"));
    assert!(bundle.en.html.contains("mso-hide:all"));
    assert!(bundle.en.html.contains("https://altered.re/pages/cards"));
    assert!(!bundle.en.html.contains(r#"class="lead""#));
    assert!(!bundle.en.html.contains(r#"target="_blank""#));
    assert!(!bundle.en.html.contains("[card"));
    assert!(bundle.en.html.contains("Highlights</h2>"));
    assert!(bundle.en.html.contains("&copy; 2026 Altered Re:Union"));
}

#[test]
fn newsletter_content_transforms_iframes_lists_and_local_png_width() {
    // Create a minimal valid PNG header with width = 1000, height = 500
    let tmp_dir = tempfile::tempdir().expect("tempdir");
    let uploads_dir = tmp_dir.path().join("uploads").join("editor");
    std::fs::create_dir_all(&uploads_dir).expect("mkdir");
    let mut png = Vec::new();
    png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    png.extend_from_slice(&13u32.to_be_bytes());
    png.extend_from_slice(b"IHDR");
    png.extend_from_slice(&1000u32.to_be_bytes()); // width = 1000 -> clamped to 544
    png.extend_from_slice(&500u32.to_be_bytes());
    png.extend_from_slice(&[8, 6, 0, 0, 0]);
    std::fs::write(uploads_dir.join("wide.png"), &png).expect("write png");

    let mut config = NewsletterConfig::new("https://altered.re", "Altered");
    config.uploads_root = Some(tmp_dir.path().to_path_buf());

    let html = concat!(
        r#"<p><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe></p>"#,
        r#"<iframe src="https://example.org/embed"></iframe>"#,
        r#"<img src="uploads/editor/wide.png" height="500" loading="lazy" srcset="x 1x">"#,
        r#"<ul><li>Parent<ul><li>Nested</li></ul></li></ul>"#,
        r#"<p style="color:#ff0000;">Custom</p>"#,
        r#"<p style="background:url(javascript:alert(1))">BadStyle</p>"#,
        r#"[btn url="/pages/cards" text="Explore"]"#,
    );

    let out = render_newsletter_content(html, &config);

    // Lone <p> around YouTube iframe was replaced by <div> (not nested inside <p>)
    assert!(out.contains(r#"<div style="margin:0 0 14px 0;"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ""#));
    assert!(out.contains(r#"https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg"#));
    assert!(out.contains(r#"width="544""#));
    // Non-YouTube safe iframe became plain link
    assert!(out.contains(r#"<a href="https://example.org/embed""#));
    // Local PNG width detected and clamped to 544; height/loading/srcset removed
    assert!(out.contains(r#"src="https://altered.re/uploads/editor/wide.png""#));
    assert!(!out.contains("height="));
    assert!(!out.contains("loading="));
    assert!(!out.contains("srcset="));
    // Nested <ul> inside <li> gets tighter margin
    assert!(out.contains("margin:6px 0 0 0; padding-left:22px;"));
    // Existing inline style wins (appended after default tag style)
    assert!(out.contains("color:#0c1a32; color:#ff0000;"));
    // Dangerous inline style stripped (replaced by clean default p style only)
    assert!(!out.contains("javascript:"));
    // [btn] table kept role="presentation" style intact without content table border-collapse
    assert!(out.contains(r#"role="presentation""#));
    assert!(out.contains(r#"background-color:#1868d0; border:1px solid #1868d0; border-radius:6px;"#));
}

#[test]
fn date_formatting_palette_css_parsing_and_error_handling() {
    assert_eq!(
        format_newsletter_date("2026-01-02", NewsletterLang::Fr).unwrap(),
        "2 janvier 2026"
    );
    assert_eq!(
        format_newsletter_date("2026-01-02", NewsletterLang::En).unwrap(),
        "Jan 2, 2026"
    );
    assert_eq!(
        format_newsletter_date("2026-12-25T18:00:00Z", NewsletterLang::Fr).unwrap(),
        "25 décembre 2026"
    );
    assert!(format_newsletter_date("not-a-date", NewsletterLang::En).is_err());

    let css = r#"
/* comment with --ac-color-primary: #ff0000; */
:root {
  --ac-color-bg-app: #f0f6ff;
  --ac-color-primary: #1868d0;
  --ac-color-primary-strong: #1050aa;
  --ac-header-border: var(--ac-color-primary-strong);
  --ac-font-family: 'Figtree', sans-serif;
}
:root[data-theme='dark'] {
  --ac-color-primary: #5ea7f8;
  --ac-color-primary-strong: #7bbbff;
  --ac-color-link: var(--ac-color-primary-strong);
}
"#;
    assert_eq!(ds_token(css, "--ac-color-primary", "light").as_deref(), Some("#1868d0"));
    assert_eq!(ds_token(css, "--ac-color-primary", "dark").as_deref(), Some("#5ea7f8"));
    assert_eq!(ds_token(css, "--ac-header-border", "light").as_deref(), Some("#1050aa"));
    assert_eq!(ds_token(css, "--ac-color-link", "dark").as_deref(), Some("#7bbbff"));

    let parsed = NewsletterPalette::from_tokens_css(css);
    assert_eq!(parsed.primary, "#1868d0");
    assert_eq!(parsed.bg, "#f0f6ff");
    assert_eq!(parsed.font, "'Figtree', sans-serif");
    assert_eq!(parsed.surface, "inherit");

    // Invalid site_url returns ContentHtmlError::InvalidUrl
    let bad_cfg = NewsletterConfig::new("", "Site");
    let req = NewsletterBuildRequest {
        article: NewsletterArticle {
            id: 1,
            title_en: "T".to_string(),
            content_en: "<p>C</p>".to_string(),
            ..Default::default()
        },
        latest: vec![],
        lang: NewsletterLang::En,
        preview: true,
    };
    assert!(build_newsletter_email(&req, &bad_cfg).is_err());

    // Serde round-trip
    let json = serde_json::to_string(&req).expect("serialize req");
    let decoded: NewsletterBuildRequest = serde_json::from_str(&json).expect("deserialize req");
    assert_eq!(decoded, req);

    // Newsletter URL helpers & YouTube-over-image precedence
    assert_eq!(
        content_html::newsletter::newsletter_rel_path("/altered/uploads/a.png", "/altered")
            .as_deref(),
        Some("uploads/a.png")
    );
    assert_eq!(
        content_html::newsletter::newsletter_rel_path("../../uploads/a.png", "").as_deref(),
        Some("uploads/a.png")
    );
    assert_eq!(
        content_html::newsletter::newsletter_abs_url("//cdn.alteredcore.org/a.png", "https://altered.re", ""),
        "https://cdn.alteredcore.org/a.png"
    );
    let cfg = NewsletterConfig::new("https://altered.re", "Altered");
    assert_eq!(
        content_html::newsletter::newsletter_news_image(
            Some("uploads/news/a.webp"),
            Some("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
            &cfg
        )
        .as_deref(),
        Some("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg")
    );
}

