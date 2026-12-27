use content_html::{
    FeatureLinkPolicy, FnLinkPolicy, IconRegistry, ShortcodeContext, ShortcodeDefinition,
    ShortcodeParam, ShortcodeRegistry, SlugBlocklistPolicy, extract_url_page_slug,
    is_safe_shortcode_url, parse_shortcode_attrs, render_icon, render_shortcodes,
    sanitize_html_links, validate_shortcode_definition,
};
use serde_json::json;

#[test]
fn shortcode_url_allowlist_matches_php_security_regressions() {
    assert!(is_safe_shortcode_url("https://altered.re/cards"));
    assert!(is_safe_shortcode_url("http://altered.re/cards"));
    assert!(is_safe_shortcode_url("/pages/news?cat=1"));
    assert!(is_safe_shortcode_url("#section-1"));
    assert!(is_safe_shortcode_url("mailto:contact@altered.re"));

    assert!(!is_safe_shortcode_url(""));
    assert!(!is_safe_shortcode_url("javascript:alert(1)"));
    assert!(!is_safe_shortcode_url("vbscript:msgbox(1)"));
    assert!(!is_safe_shortcode_url(
        "data:text/html,<script>alert(1)</script>"
    ));
    assert!(!is_safe_shortcode_url("//evil.test/phish"));
    assert!(!is_safe_shortcode_url("/\\evil.test/phish"));
    assert!(!is_safe_shortcode_url("https://altered.re/\nfoo"));
    assert!(!is_safe_shortcode_url("relative/no-leading-slash"));
}

#[test]
fn btn_shortcode_styles_icons_newtab_and_xss_blocking() {
    let ctx = ShortcodeContext::default();

    // RAA-005 regressions
    assert_eq!(
        render_shortcodes(r#"[btn url="javascript:alert(1)" text="Click"]"#, &ctx),
        ""
    );
    assert_eq!(
        render_shortcodes(r#"[btn url="&#106;avascript:alert(1)" text="Click"]"#, &ctx),
        ""
    );
    assert_eq!(
        render_shortcodes(r#"[btn url="//evil.test" text="Click"]"#, &ctx),
        ""
    );

    // Missing URL keeps original raw shortcode
    assert_eq!(
        render_shortcodes(r#"[btn text="NoUrl"]"#, &ctx),
        r#"[btn text="NoUrl"]"#
    );

    // Default style + TinyMCE encoded quotes
    let ok = render_shortcodes(
        r#"[btn url=&quot;/pages/cards&quot; text=&quot;Cards &amp; Sets&quot;]"#,
        &ctx,
    );
    assert_eq!(
        ok,
        r#"<a href="/pages/cards" class="btn btn-primary-altered btn-sm">Cards &amp; Sets</a>"#
    );

    // Style "none" omits class attribute; newtab="1" adds target + rel
    let none = render_shortcodes(
        r#"[btn url="https://altered.re" text="Home" style="none" newtab="1"]"#,
        &ctx,
    );
    assert_eq!(
        none,
        r#"<a href="https://altered.re" target="_blank" rel="noopener noreferrer">Home</a>"#
    );

    // newtab="0" omits target
    let same_tab = render_shortcodes(
        r#"[btn url="/pages/news" text="News" style="secondary" newtab="0"]"#,
        &ctx,
    );
    assert_eq!(
        same_tab,
        r#"<a href="/pages/news" class="btn btn-outline-secondary">News</a>"#
    );

    // Icon before & after + Altered fak glyph
    let with_icon_after = render_shortcodes(
        r#"[btn url="/pages/cards" text="View" icon="fa-solid fa-eye" iconpos="after"]"#,
        &ctx,
    );
    assert!(with_icon_after.contains(r#"class="ac-icon ms-1""#));
    assert!(with_icon_after.find("View").unwrap() < with_icon_after.find("<svg").unwrap());

    let with_icon_before = render_shortcodes(
        r#"[btn url="/pages/cards" text="View" icon="fa-solid fa-eye" iconpos="before"]"#,
        &ctx,
    );
    assert!(with_icon_before.contains(r#"class="ac-icon me-1""#));
    assert!(with_icon_before.find("<svg").unwrap() < with_icon_before.find("View").unwrap());

    let with_fak = render_shortcodes(
        r#"[btn url="/pages/cards" text="Col" icon="fak fa-collection"]"#,
        &ctx,
    );
    assert!(with_fak.contains(r#"<i class="fak fa-collection ms-1" aria-hidden="true"></i>"#));
}

#[test]
fn section_title_and_card_shortcodes_match_php() {
    let ctx = ShortcodeContext::new("", "https://cdn.alteredcore.org", "fr");

    assert_eq!(
        render_shortcodes(r#"[section-title text="Latest <news>" size="lg"]"#, &ctx),
        r#"<div class="section-title mb-0" style="font-size:1.3rem"><span>Latest &lt;news&gt;</span></div>"#
    );
    assert_eq!(
        render_shortcodes(r#"[section-title text="Default"]"#, &ctx),
        r#"<div class="section-title mb-0"><span>Default</span></div>"#
    );
    assert_eq!(
        render_shortcodes(r#"[section-title size="xl"]"#, &ctx),
        r#"[section-title size="xl"]"#
    );

    // [card] common + unique + accessibility attrs (SiteApiTest parity)
    let cards = render_shortcodes(
        r#"[card ref="ALT_CORE_B_AX_01_C" lang="en"] [card ref="ALT_CORE_B_AX_01_U_42" lang="de"] [altered-card-unique ref="ALT_CORE_B_AX_01_U_5" width="120" height="160"]"#,
        &ctx,
    );
    assert_eq!(cards.matches(r#"role="button" tabindex="0""#).count(), 3);
    assert!(cards.contains(r#"data-unique="0""#));
    assert!(cards.contains(r#"data-unique="1""#));
    assert!(cards.contains(r#"https://cdn.alteredcore.org/cards/en/CORE/ALT_CORE_B_AX_01_C.webp"#));
    assert!(cards.contains(r#"https://cdn.alteredcore.org/cards/de/CORE/ALT_CORE_B_AX_01_U_42.webp"#));
    assert!(cards.contains(r#"data-url="/pages/card?ref=ALT_CORE_B_AX_01_C&amp;card_lang=en""#));
    assert!(cards.contains(r#"https://cdn.alteredcore.org/cards/fr/CORE/ALT_CORE_B_AX_01_U_5.webp"#));
    assert!(cards.contains("width:120px;height:160px"));

    // [altered-card] uses ctx.lang and clamps dimensions to 16..=1200
    let img = render_shortcodes(
        r#"[altered-card ref="ALT_ALIZE_B_01_C" width="0" height="250"]"#,
        &ctx,
    );
    assert_eq!(
        img,
        r#"<img src="https://cdn.alteredcore.org/cards/fr/ALIZE/ALT_ALIZE_B_01_C.webp" alt="ALT_ALIZE_B_01_C" style="width:16px;height:250px;object-fit:contain;border-radius:8px;display:inline-block;vertical-align:bottom" loading="lazy">"#
    );

    // Invalid ref or missing set segment leaves raw shortcode intact (no double-slash CDN URL)
    assert_eq!(
        render_shortcodes(r#"[card ref="../evil" lang="en"]"#, &ctx),
        r#"[card ref="../evil" lang="en"]"#
    );
    assert_eq!(
        render_shortcodes(r#"[card ref="NOUNDERSCORE" lang="en"]"#, &ctx),
        r#"[card ref="NOUNDERSCORE" lang="en"]"#
    );
    assert_eq!(
        render_shortcodes(r#"[card ref="ALT__01_C" lang="en"]"#, &ctx),
        r#"[card ref="ALT__01_C" lang="en"]"#
    );
    assert_eq!(
        render_shortcodes(r#"[altered-card ref="NOSET"]"#, &ctx),
        r#"[altered-card ref="NOSET"]"#
    );
}

#[test]
fn feature_policy_blocks_shortcodes_and_unwraps_html_anchors_ignoring_data_href() {
    let policy = SlugBlocklistPolicy::new(["decks", "card"])
        .with_alias_groups([vec!["decks", "rebuilder"], vec!["card", "tr-card"]])
        .with_base_url("")
        .with_server_host("altered.re");

    assert!(policy.is_url_blocked("/pages/decks?id=1"));
    assert!(policy.is_url_blocked("/pages/rebuilder"));
    assert!(policy.is_url_blocked("https://altered.re/pages/tr-card?ref=1"));
    assert!(!policy.is_url_blocked("https://other.example/pages/decks"));
    assert!(!policy.is_url_blocked("/pages/news"));
    assert_eq!(
        extract_url_page_slug("/sub/pages/decks/abc/edit", "/sub", ""),
        Some("decks".to_string())
    );

    let ctx = ShortcodeContext::default().with_policy(&policy);
    let html_out = render_shortcodes(
        r#"Before [btn url="/pages/rebuilder" text="CTA"] and <a href="/pages/decks?a=1">LinkText</a> and [card ref="ALT_CORE_B_AX_01_C" lang="en"] after"#,
        &ctx,
    );
    assert!(!html_out.to_ascii_lowercase().contains("<a "));
    assert!(html_out.contains("LinkText"));
    // Card detail URL cleared when `card` is blocked
    assert!(html_out.contains(r#"data-url="""#));

    // WPC-018: sanitize_html_links ignores data-href attributes
    assert_eq!(
        sanitize_html_links(
            r#"<a data-href="/pages/news" href="/pages/decks">Decks</a>"#,
            &policy
        ),
        "Decks"
    );
    let allowed = r#"<a data-href="/pages/decks" href="/pages/news">News</a>"#;
    assert_eq!(sanitize_html_links(allowed, &policy), allowed);

    // Closure-backed policy
    let fn_policy = FnLinkPolicy::new(|u| u.contains("/pages/secret"));
    let fn_ctx = ShortcodeContext::default().with_policy(&fn_policy);
    assert_eq!(
        render_shortcodes(
            r#"[btn url="/pages/secret" text="Hidden"]<a href="/pages/secret">KeepText</a>"#,
            &fn_ctx
        ),
        "KeepText"
    );
}

#[test]
fn icons_match_design_system_test_expectations() {
    let house = render_icon("house", "", None);
    assert!(house.starts_with(r#"<svg class="ac-icon""#));
    assert!(house.contains(r#"aria-hidden="true""#));

    let labeled = render_icon("trash-2", "", Some("Delete"));
    assert!(labeled.contains(r#"aria-label="Delete""#));

    let fa_house = render_icon("fa-solid fa-house me-1", "", None);
    assert!(fa_house.contains(r#"class="ac-icon me-1""#));

    let fa_xmark = render_icon("fa-solid fa-xmark", "", None);
    assert!(fa_xmark.contains("M18 6 6 18"));

    let spin = render_icon("fa-solid fa-spinner fa-spin", "", None);
    assert!(spin.contains("ac-icon--spin"));

    let gh = render_icon("brand-github", "", None);
    assert!(gh.contains(r#"fill="currentColor""#));

    assert_eq!(render_icon("no-such-icon", "", None), "");
    assert_eq!(
        render_icon("fak fa-collection", "", None),
        r#"<i class="fak fa-collection" aria-hidden="true"></i>"#
    );
    assert!(!render_icon(r#""><script>"#, "", None).contains("<script>"));

    // Sprite SVG dynamic loading
    let mut custom = IconRegistry::empty();
    custom.load_sprite_svg(
        r#"<svg><symbol id="custom-star" viewBox="0 0 24 24"><path d="M1 1"/></symbol></svg>"#,
    );
    assert!(custom.render("custom-star", "ms-1", None).contains(r#"<path d="M1 1"/>"#));
}

#[test]
fn shortcode_registry_loads_tinymce_json_and_expands_custom_shortcodes() {
    let json_payload = r#"{
      "shortcodes": [
        {
          "tag": "btn",
          "button_id": "altered_btn",
          "label": "Button / Link",
          "description": "Insert a styled button or link",
          "mce_icon": "link",
          "params": [
            { "name": "url", "type": "input", "label": "URL", "required": true, "default": "" },
            { "name": "newtab", "type": "checkbox", "label": "Open in new tab", "required": false, "default": false }
          ]
        },
        {
          "tag": "callout",
          "button_id": "altered_callout",
          "label": "Callout Box",
          "description": "Highlighted notice",
          "mce_icon": "warning",
          "params": [
            { "name": "tone", "type": "selectbox", "label": "Tone", "required": false, "default": "info" },
            { "name": "text", "type": "input", "label": "Text", "required": true, "default": "" }
          ],
          "template": "<div class=\"ac-notice ac-notice--{{tone}}\">{{text}}</div>"
        }
      ]
    }"#;

    let tmp = tempfile::NamedTempFile::new().expect("temp file");
    std::fs::write(tmp.path(), json_payload).expect("write json");

    let mut reg = ShortcodeRegistry::from_json_file(tmp.path()).expect("load registry");
    assert_eq!(reg.definitions().len(), 2);
    assert!(reg.to_json_pretty().expect("serialize").contains("altered_callout"));

    // Programmatic handler
    reg.register_handler("badge", |inv, _ctx| {
        let label = inv.attrs.get("label")?;
        Some(format!(r#"<span class="ac-badge">{}</span>"#, content_html::escape_html(label)))
    })
    .expect("register badge");

    let ctx = ShortcodeContext::default();
    let rendered = reg.render(
        r#"[btn url="/pages/cards" text="Cards"] [callout text="Watch <out>"] [callout tone="warning"] [badge label="New"]"#,
        &ctx,
    );
    assert!(rendered.contains(r#"href="/pages/cards""#));
    assert!(rendered.contains(r#"<div class="ac-notice ac-notice--info">Watch &lt;out&gt;</div>"#));
    // Missing required `text` leaves raw shortcode untouched
    assert!(rendered.contains(r#"[callout tone="warning"]"#));
    assert!(rendered.contains(r#"<span class="ac-badge">New</span>"#));

    // Definition validation
    let mut def = ShortcodeDefinition {
        tag: "my-box".to_string(),
        button_id: String::new(),
        label: "My Box".to_string(),
        description: String::new(),
        mce_icon: String::new(),
        params: vec![ShortcodeParam {
            name: "title".to_string(),
            param_type: "input".to_string(),
            label: "Title".to_string(),
            required: true,
            default: json!(""),
            placeholder: None,
            items: None,
        }],
        template: None,
    };
    validate_shortcode_definition(&mut def).expect("valid def");
    assert_eq!(def.button_id, "altered_my-box");

    let mut bad = def.clone();
    bad.tag = "123Invalid".to_string();
    assert!(validate_shortcode_definition(&mut bad).is_err());

    let parsed = parse_shortcode_attrs(r#"a="one" b='two' c=three"#);
    assert_eq!(parsed.get("a").map(String::as_str), Some("one"));
    assert_eq!(parsed.get("b").map(String::as_str), Some("two"));
    assert_eq!(parsed.get("c").map(String::as_str), Some("three"));
}

#[test]
fn custom_json_template_blocks_unsafe_and_disabled_urls_and_handles_anchor_edge_cases() {
    let json_payload = r#"{
      "shortcodes": [
        {
          "tag": "cta",
          "label": "Custom CTA",
          "params": [
            { "name": "url", "type": "input", "label": "URL", "required": true, "default": "" },
            { "name": "label", "type": "input", "label": "Label", "required": false, "default": "Open" }
          ],
          "template": "<a class=\"ac-cta\" href=\"{{url}}\">{{label}}</a>"
        }
      ]
    }"#;

    let reg = ShortcodeRegistry::from_json_str(json_payload).expect("parse custom json");
    let policy = SlugBlocklistPolicy::new(["decks"]);
    let ctx = ShortcodeContext::default().with_policy(&policy);

    assert_eq!(
        reg.render(r#"[cta url="javascript:alert(1)" label="Bad"]"#, &ctx),
        ""
    );
    assert_eq!(
        reg.render(r#"[cta url="/pages/decks" label="Blocked"]"#, &ctx),
        ""
    );
    assert_eq!(
        reg.render(r#"[cta url="/pages/news"]"#, &ctx),
        r#"<a class="ac-cta" href="/pages/news">Open</a>"#
    );

    // Case-insensitive tags, nested markup inside blocked <a>, single/unquoted/entity href
    let mixed = concat!(
        r#"<a href="/pages/news">Keep</a> "#,
        r#"<A HREF='/pages/decks'><strong>Decks</strong></A> "#,
        r#"<a href=/pages/decks>Unquoted</a> "#,
        r#"<a href="&#47;pages&#47;decks">Entity</a> "#,
        r#"[BTN url="/pages/news" style="danger_sm"]"#,
    );
    let out = render_shortcodes(mixed, &ctx);
    assert!(out.contains(r#"<a href="/pages/news">Keep</a>"#));
    assert!(out.contains("<strong>Decks</strong>"));
    assert!(out.contains("Unquoted"));
    assert!(out.contains("Entity"));
    assert!(!out.contains("/pages/decks"));
    assert!(out.contains(r#"class="btn btn-outline-danger btn-sm">/pages/news</a>"#));
}

#[test]
fn shortcode_single_pass_prevents_cross_pass_attribute_breakout_and_nested_dom() {
    use content_html::sanitize_html_content;
    use content_html::shortcodes::{render_btn, render_card, render_section_title};

    let ctx = ShortcodeContext::default();

    // Exact Wave 4 #173-1 repro payloads (both individually and together on the same CMS page)
    let repro_attr_breakout =
        r#"[btn url="https://example.com/?a=&#91;section-title text=&#34;NESTED1&#34;&#93;" text="Nested1"]"#;
    let repro_unquoted_nested =
        r#"[btn url="https://example.com/?a=&#91;section-title text=NESTED1&#93;" text="Nested1"]"#;
    let repro_nested_interactive =
        r#"[btn url="https://example.com/" text="&amp;#91;card ref=ALT_CORE_B_AX_01_C&amp;#93;"]"#;

    let combined = format!("{repro_attr_breakout} {repro_unquoted_nested} {repro_nested_interactive}");

    // 1. Direct built-in shortcode expansion
    let out = render_shortcodes(&combined, &ctx);
    assert!(
        !out.contains("<div class=\"section-title"),
        "must not expand [section-title] inside emitted href: {out}"
    );
    assert!(
        !out.contains("altered-card-embed"),
        "must not expand [card] inside emitted <a> text: {out}"
    );
    assert_eq!(out.matches("<a href=").count(), 3, "expected 3 clean anchors: {out}");
    assert_eq!(out.matches("</a>").count(), 3, "expected 3 closing anchors: {out}");
    assert!(
        out.contains(r#"<a href="https://example.com/" class="btn btn-primary-altered btn-sm">&#91;card ref=ALT_CORE_B_AX_01_C&#93;</a>"#),
        "expected literal bracketed text inside anchor: {out}"
    );

    // 2. Full CMS pipeline: sanitize_html_content -> ShortcodeRegistry::render
    let reg_json = r#"{
      "shortcodes": [
        {
          "tag": "callout",
          "label": "Callout",
          "params": [{ "name": "text", "type": "input", "label": "Text", "required": true, "default": "" }],
          "template": "<div class=\"ac-notice\">{{text}}</div>"
        }
      ]
    }"#;
    let reg = ShortcodeRegistry::from_json_str(reg_json).expect("valid registry");
    let cms_input = format!(
        "<p>{repro_attr_breakout}</p><p>{repro_nested_interactive}</p><p>[btn url=\"https://example.com/\" text=\"&amp;#91;callout text=NESTED&amp;#93;\"]</p><p>[callout text=\"&amp;#91;btn url=/pages/cards text=NESTED&amp;#93;\"]</p>"
    );
    let sanitized = sanitize_html_content(&cms_input);
    let rendered = reg.render(&sanitized, &ctx);
    assert!(
        !rendered.contains("<div class=\"section-title"),
        "CMS pipeline expanded section-title: {rendered}"
    );
    assert!(!rendered.contains("altered-card-embed"), "CMS pipeline expanded card: {rendered}");
    assert_eq!(
        rendered.matches("ac-notice").count(),
        1,
        "custom shortcode must not expand inside [btn]: {rendered}"
    );
    assert!(
        rendered.contains(r#"<div class="ac-notice">&#91;btn url=/pages/cards text=NESTED&#93;</div>"#),
        "built-in [btn] must not expand inside custom shortcode: {rendered}"
    );

    // 3. Pre-existing HTML tags, attributes, comments, and raw-text tags must never have shortcodes expanded
    let existing_html = concat!(
        r#"<a href="https://example.com/?x=[section-title text=BOOM]">Link</a>"#,
        r#"<img alt="[card ref=ALT_CORE_B_AX_01_C]" src="/x.png">"#,
        r#"<!-- [btn url="/pages/cards" text="Commented"] -->"#,
        r#"<textarea>[btn url="/pages/cards" text="InTextarea"]</textarea>"#,
        r#"<p>1 < 2 [btn url="/pages/cards" text="Allowed"]</p>"#,
    );
    let safe_existing = render_shortcodes(existing_html, &ctx);
    assert!(safe_existing.contains(r#"href="https://example.com/?x=[section-title text=BOOM]""#));
    assert!(safe_existing.contains(r#"alt="[card ref=ALT_CORE_B_AX_01_C]""#));
    assert!(safe_existing.contains(r#"<!-- [btn url="/pages/cards" text="Commented"] -->"#));
    assert!(safe_existing.contains(r#"<textarea>[btn url="/pages/cards" text="InTextarea"]</textarea>"#));
    assert!(safe_existing.contains(r#"<p>1 < 2 <a href="/pages/cards" class="btn btn-primary-altered btn-sm">Allowed</a></p>"#));

    // 4. Even manual two-pass chaining of individual render_* functions stays safe (brackets escaped + HTML tags skipped)
    let chained = render_card(
        &render_section_title(&render_btn(&combined, &ctx)),
        &ctx,
    );
    assert!(!chained.contains("<div class=\"section-title"));
    assert!(!chained.contains("altered-card-embed"));

    // 5. Icon attribute with bracketed shortcode payload cannot break out either
    let icon_nested = render_shortcodes(
        r#"[btn url="https://example.com/" text="Hi" icon="fak &#91;section-title text=BOOM&#93;"]"#,
        &ctx,
    );
    assert!(!icon_nested.contains("section-title mb-0"));
    assert!(!icon_nested.contains("[section-title"));
}

#[test]
fn altered_card_dimensions_are_clamped_and_malformed_inputs_stay_linear() {
    let ctx = ShortcodeContext::new("", "https://cdn.alteredcore.org", "en");

    // #173-6: unbounded width/height clamped to 16..=1200 on both [altered-card] and [altered-card-unique]
    let big_small = render_shortcodes(
        r#"[altered-card ref="ALT_CORE_B_AX_01_C" width="999999" height="-50"]"#,
        &ctx,
    );
    assert!(
        big_small.contains("width:1200px;height:16px;"),
        "expected width:1200px;height:16px, got: {big_small}"
    );

    let overflow_unique = render_shortcodes(
        r#"[altered-card-unique ref="ALT_CORE_B_AX_01_U_1" width="999999999999999" height="-999999999999999"]"#,
        &ctx,
    );
    assert!(
        overflow_unique.contains("width:1200px;height:16px;"),
        "expected overflow clamping to 1200px/16px, got: {overflow_unique}"
    );

    let in_range = render_shortcodes(
        r#"[altered-card ref="ALT_CORE_B_AX_01_C" width="16" height="1200"]"#,
        &ctx,
    );
    assert!(in_range.contains("width:16px;height:1200px;"));

    // Adversarial unclosed brackets / tags complete cleanly without quadratic blowup
    let repeated_sc = "[btn ".repeat(5_000);
    assert_eq!(render_shortcodes(&repeated_sc, &ctx), repeated_sc);
    let repeated_tags = "<a title=\"".repeat(5_000);
    assert_eq!(render_shortcodes(&repeated_tags, &ctx), repeated_tags);

    // One quote left open after many tags: every `<` used to rescan the whole tail.
    let open_quote = format!("{}\">[btn url=\"/x\" text=\"X\"]", "<a ".repeat(100_000));
    let started = std::time::Instant::now();
    assert!(render_shortcodes(&open_quote, &ctx) == open_quote, "the open tag must be kept verbatim");
    assert!(
        started.elapsed() < std::time::Duration::from_secs(5),
        "unclosed quote took {:?}",
        started.elapsed()
    );
}

