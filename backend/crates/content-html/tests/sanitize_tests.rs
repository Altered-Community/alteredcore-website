use std::collections::BTreeMap;

use content_html::{
    HtmlSanitizer, SanitizeOptions, UrlContext, decode_css_escapes, normalize_style_rule_pattern,
    sanitize_html_content, sanitize_html_content_with_options, sanitize_html_url,
    sanitize_inline_style, sanitize_srcset,
};

#[test]
fn empty_and_whitespace_inputs_returned_unchanged() {
    assert_eq!(sanitize_html_content(""), "");
    assert_eq!(sanitize_html_content("   \n\t  "), "   \n\t  ");
}

#[test]
fn strips_xss_tags_handlers_and_schemes() {
    let payload = concat!(
        r#"<p onclick="alert(1)" ONMOUSEOVER="evil()" data-ok="1" aria-label="Safe">Hello</p>"#,
        r#"<script>alert('xss')</script>"#,
        r#"<style>body{background:url(javascript:alert(1))}</style>"#,
        r#"<svg onload="alert(1)"><circle r="5"/></svg>"#,
        r#"<math><mi>x</mi></math>"#,
        r#"<object data="evil.swf">bad</object>"#,
        r#"<applet code="Evil.class">bad</applet>"#,
        r#"<form action="https://evil.test"><input type="text"><textarea>x</textarea><select><option>a</option></select></form>"#,
        r#"<meta http-equiv="refresh" content="0;url=evil">"#,
        r#"<link rel="stylesheet" href="https://evil.test/x.css">"#,
        r#"<base href="https://evil.test/">"#,
        r#"<template><script>boom()</script></template>"#,
        r#"<noscript><img src="x"></noscript>"#,
        r#"<xmp><script>x</script></xmp>"#,
        r#"<!-- hidden comment -->"#,
        r#"<embed src="evil.swf"><p>SiblingAfterEmbed</p>"#,
    );

    let out = sanitize_html_content(payload);
    assert!(out.contains(r#"<p"#) && out.contains("Hello</p>"));
    assert!(out.contains(r#"data-ok="1""#));
    assert!(out.contains(r#"aria-label="Safe""#));
    assert!(out.contains("<p>SiblingAfterEmbed</p>"));

    for forbidden in [
        "<script",
        "alert(",
        "<style",
        "<svg",
        "<math",
        "<object",
        "<applet",
        "<form",
        "<input",
        "<textarea",
        "<select",
        "<option",
        "<meta",
        "<link",
        "<base",
        "<template",
        "<noscript",
        "<xmp",
        "<embed",
        "onclick",
        "onmouseover",
        "hidden comment",
        "boom()",
    ] {
        assert!(
            !out.to_ascii_lowercase().contains(forbidden),
            "sanitized output must not contain '{forbidden}', got: {out}"
        );
    }
}

#[test]
fn unwraps_unknown_benign_tags_and_preserves_shortcodes() {
    let html = r#"<font color="red">Hello</font> <center><strong>World</strong></center><p>[btn url="/pages/cards" text="Cards" icon="fa-solid fa-eye"]</p>"#;
    let out = sanitize_html_content(html);
    assert!(!out.contains("<font"));
    assert!(!out.contains("<center"));
    assert!(out.contains("Hello <strong>World</strong>"));
    assert!(out.contains(r#"[btn url="/pages/cards" text="Cards" icon="fa-solid fa-eye"]"#));
}

#[test]
fn prevents_svg_iframe_namespace_mxss() {
    let mxss = r#"<svg><iframe><a title="</iframe><img src onerror=alert(1)>">test"#;
    let out = sanitize_html_content(mxss);
    assert!(!out.to_ascii_lowercase().contains("onerror"));
    assert!(!out.to_ascii_lowercase().contains("<iframe"));
    assert!(!out.to_ascii_lowercase().contains("<svg"));
}

#[test]
fn strips_dangerous_url_schemes_and_preserves_safe_urls() {
    let html = concat!(
        r#"<a href="javascript:alert(1)">js</a>"#,
        r#"<a href="JaVaScRiPt:alert(1)">JS</a>"#,
        "<a href=\"java\tscript:alert(1)\">tabjs</a>",
        r#"<a href="vbscript:msgbox(1)">vbs</a>"#,
        r#"<a href="data:text/html,<script>alert(1)</script>">data</a>"#,
        r#"<a href="//evil.test/phish">proto-rel</a>"#,
        r#"<a href="/\evil.test/phish">bslash</a>"#,
        r#"<a href="../etc/passwd">traversal</a>"#,
        r#"<a href="https://altered.re/pages/cards">https</a>"#,
        r#"<a href="/pages/news?cat=1">rel</a>"#,
        r##"<a href="#top">hash</a>"##,
        r#"<a href="mailto:hi@altered.re">mail</a>"#,
        r#"<a href="tel:+33 (1) 23-45">tel</a>"#,
        r#"<img src="uploads/editor/pic.webp" alt="pic">"#,
        r#"<img src="data:image/png;base64,iVBORw0KGgo=" alt="png">"#,
        r#"<img src="data:image/svg+xml;base64,PHN2Zz4=" alt="svgbad">"#,
        r#"<img src="mailto:hi@altered.re" alt="mailbad">"#,
    );

    let out = sanitize_html_content(html);
    assert!(!out.to_ascii_lowercase().contains("javascript:"));
    assert!(!out.to_ascii_lowercase().contains("vbscript:"));
    assert!(!out.contains("data:text/html"));
    assert!(!out.contains("data:image/svg+xml"));
    assert!(!out.contains("//evil.test"));
    assert!(!out.contains("../etc/passwd"));

    assert!(out.contains(r#"href="https://altered.re/pages/cards""#));
    assert!(out.contains(r#"href="/pages/news?cat=1""#));
    assert!(out.contains(r##"href="#top""##));
    assert!(out.contains(r#"href="mailto:hi@altered.re""#));
    assert!(out.contains(r#"href="tel:+33 (1) 23-45""#));
    assert!(out.contains(r#"src="uploads/editor/pic.webp""#));
    assert!(out.contains(r#"src="data:image/png;base64,iVBORw0KGgo=""#));
    // mailto: is allowed on <a> but NOT on <img>
    assert!(!out.contains(r#"src="mailto:hi@altered.re""#));
}

#[test]
fn iframe_only_allows_youtube_embeds() {
    let valid = r#"<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0" width="560" height="315" allowfullscreen=""></iframe>"#;
    let out_valid = sanitize_html_content(valid);
    assert!(out_valid.contains(r#"<iframe"#));
    assert!(out_valid.contains(r#"src="https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0""#));

    let nocookie = r#"<iframe src="https://www.youtube-nocookie.com/embed/abcdefghijk"></iframe>"#;
    assert!(sanitize_html_content(nocookie).contains("youtube-nocookie.com/embed/abcdefghijk"));

    for bad in [
        r#"<iframe src="http://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>"#,
        r#"<iframe src="https://evil.test/embed/dQw4w9WgXcQ">fallback</iframe>"#,
        r#"<iframe src="javascript:alert(1)">bad</iframe>"#,
        r#"<iframe src="https://www.youtube.com/embed/short">bad</iframe>"#,
        r#"<iframe>missing src</iframe>"#,
    ] {
        let out = sanitize_html_content(bad);
        assert!(
            !out.to_ascii_lowercase().contains("<iframe"),
            "invalid iframe should be removed completely for input '{bad}', got: {out}"
        );
        assert!(
            !out.contains("fallback") && !out.contains("missing src"),
            "invalid iframe fallback text should be dropped, got: {out}"
        );
    }
}

#[test]
fn anchor_target_blank_enforces_noopener_noreferrer_and_button_forces_type() {
    let html = concat!(
        r#"<a href="https://altered.re" target="_blank">New</a>"#,
        r#"<a href="https://altered.re" target="_blank" rel="external">Ext</a>"#,
        r#"<a href="https://altered.re" target="_self">Self</a>"#,
        r#"<a href="https://altered.re" target="evil_window">BadTarget</a>"#,
        r#"<button>Default</button>"#,
        r#"<button type="submit">Submit</button>"#,
    );
    let out = sanitize_html_content(html);
    assert!(out.contains(r#"target="_blank""#));
    assert!(out.contains(r#"rel="noopener noreferrer""#));
    assert!(out.contains(r#"rel="external noopener noreferrer""#));
    assert!(out.contains(r#"target="_self""#));
    assert!(!out.contains("evil_window"));
    assert_eq!(out.matches(r#"type="button""#).count(), 2);
    assert!(!out.contains(r#"type="submit""#));
}

#[test]
fn attribute_allowlists_and_value_validators() {
    let html = concat!(
        r#"<div tabindex="0" aria-hidden="true" aria-bad_name="1" data-card_id.v2="ok" data-bad$="no">x</div>"#,
        r#"<div tabindex="5">badtab</div>"#,
        r#"<img src="/a.webp" loading="LAZY" decoding="Async" srcset="/a.webp 1x, ../bad.webp 2x, /b.webp 800w">"#,
        r#"<img src="/b.webp" loading="invalid" decoding="nope" srcset="/a.webp bad-desc">"#,
    );
    let out = sanitize_html_content(html);
    assert!(out.contains(r#"tabindex="0""#));
    assert!(!out.contains(r#"tabindex="5""#));
    assert!(out.contains(r#"aria-hidden="true""#));
    assert!(!out.contains("aria-bad_name"));
    assert!(out.contains(r#"data-card_id.v2="ok""#));
    assert!(!out.contains("data-bad"));
    assert!(out.contains(r#"loading="lazy""#));
    assert!(out.contains(r#"decoding="async""#));
    assert!(!out.contains(r#"loading="invalid""#));
    assert!(!out.contains(r#"decoding="nope""#));
    assert!(out.contains(r#"srcset="/a.webp 1x, /b.webp 800w""#));
    assert!(!out.contains("../bad.webp"));
    assert!(!out.contains("bad-desc"));
}

#[test]
fn inline_style_sanitization_and_black_color_strip() {
    let html = concat!(
        r#"<p style="color: #000; font-size: 16px;">A</p>"#,
        r#"<p style="color: black !important">B</p>"#,
        r#"<p style="color: rgb(0, 0, 0); background-image: url(https://cdn.alteredcore.org/bg.png)">C</p>"#,
        r#"<p style="width: expression(alert(1)); background: url(javascript:alert(1)); -moz-binding: url(/x.xml); color: #1868d0">D</p>"#,
        r#"<p style="background: url(\6a avascript:alert(1)); color: e\78 pression(1); background-image: url(//evil.test/x.png); padding: 8px">E</p>"#,
        r#"<p style="background: /* comment */ url(data:text/html,hi); margin: 4px">F</p>"#,
    );
    let out = sanitize_html_content(html);
    assert!(out.contains(r#"style="font-size: 16px""#));
    assert!(out.contains("<p>B</p>"));
    assert!(out.contains(r#"background-image: url(https://cdn.alteredcore.org/bg.png)"#));
    assert!(out.contains(r#"style="color: #1868d0""#));
    assert!(out.contains(r#"style="padding: 8px""#));
    assert!(out.contains(r#"style="margin: 4px""#));
    assert!(!out.to_ascii_lowercase().contains("expression"));
    assert!(!out.to_ascii_lowercase().contains("javascript"));
    assert!(!out.to_ascii_lowercase().contains("-moz-binding"));
    assert!(!out.contains("//evil.test"));
    assert!(!out.contains("data:text/html"));
}

#[test]
fn custom_inline_style_strip_rules_tolerate_pcre_delimiters() {
    assert_eq!(normalize_style_rule_pattern("/foo|bar/i"), "foo|bar");
    assert_eq!(normalize_style_rule_pattern("foo|bar"), "foo|bar");
    assert_eq!(decode_css_escapes(r"\6a avascript\:x"), "javascript:x");

    let default_rules = content_html::CompiledStyleStripRules::default();
    assert_eq!(
        sanitize_inline_style("color: #000000; font-weight: 700; behavior: url(x.htc)", &default_rules),
        "font-weight: 700"
    );
    assert_eq!(
        sanitize_inline_style("background: url(https://cdn.alteredcore.org/x.png; unclosed", &default_rules),
        ""
    );

    let mut rules = BTreeMap::new();
    rules.insert("font-family".to_string(), "/.+/i".to_string());
    let opts = SanitizeOptions {
        allow_scripts: false,
        inline_style_strip: rules,
    };
    let out = sanitize_html_content_with_options(
        r#"<span style="font-family: Arial; font-weight: 700">Hi</span>"#,
        opts,
    )
    .expect("valid options");
    assert!(out.contains(r#"style="font-weight: 700""#));
    assert!(!out.contains("font-family"));
}

#[test]
fn allow_scripts_opt_in_preserves_safe_script_and_blocks_bad_script_src() {
    let html = r#"<p>Hi</p><script src="/js/widget.js" defer=""></script><script src="javascript:alert(1)"></script>"#;

    let default_out = sanitize_html_content(html);
    assert!(!default_out.contains("<script"));

    let opts = SanitizeOptions {
        allow_scripts: true,
        ..SanitizeOptions::default()
    };
    let sanitizer = HtmlSanitizer::new(opts).expect("valid sanitizer");
    let allowed_out = sanitizer.sanitize(html);
    assert!(allowed_out.contains(r#"<script src="/js/widget.js" defer="">"#));
    assert!(!allowed_out.contains("javascript:"));
}

#[test]
fn sanitize_html_url_and_srcset_unit_edge_cases() {
    assert_eq!(
        sanitize_html_url("https://altered.re/cards", UrlContext::Href).as_deref(),
        Some("https://altered.re/cards")
    );
    assert_eq!(sanitize_html_url("http:/evil.test", UrlContext::Href), None);
    assert_eq!(sanitize_html_url("https://", UrlContext::Href), None);
    assert_eq!(sanitize_html_url("//evil.test/a", UrlContext::Href), None);
    assert_eq!(sanitize_html_url("/\\evil.test/a", UrlContext::Href), None);
    assert_eq!(
        sanitize_html_url("data:image/webp;base64,UklGRh4=", UrlContext::Img).as_deref(),
        Some("data:image/webp;base64,UklGRh4=")
    );
    assert_eq!(
        sanitize_html_url("data:image/webp;base64,UklGRh4=", UrlContext::Media),
        None
    );
    assert_eq!(
        sanitize_srcset("uploads/a.webp 1x, uploads/b.webp 2x").as_deref(),
        Some("uploads/a.webp 1x, uploads/b.webp 2x")
    );
    assert_eq!(sanitize_srcset("javascript:evil 1x"), None);
}

#[test]
fn preserves_full_allowed_cms_tag_and_attribute_matrix() {
    let html = concat!(
        r#"<article class="post" id="p1" lang="en" dir="ltr"><header><h1>H1</h1><h2>H2</h2><h3>H3</h3><h4>H4</h4><h5>H5</h5><h6>H6</h6></header>"#,
        r#"<main><section><figure><picture><source srcset="/a.webp 1x" media="(min-width: 600px)" type="image/webp"><img src="/a.webp" alt="alt" width="100" height="80" sizes="100vw" referrerpolicy="no-referrer"></picture><figcaption>Cap</figcaption></figure>"#,
        r#"<dl><dt>Term</dt><dd>Def</dd></dl><ol start="2" reversed="" type="a"><li value="3">Item</li></ol><ul><li>Bullet</li></ul>"#,
        r#"<table border="1" cellpadding="2" cellspacing="0" width="100%"><caption>Cap</caption><colgroup span="2"><col span="1" width="50%"></colgroup><thead><tr><th colspan="2" scope="col" align="left">H</th></tr></thead><tbody><tr><td rowspan="1" valign="top">C</td></tr></tbody><tfoot><tr><td>F</td></tr></tfoot></table>"#,
        r#"<blockquote cite="https://altered.re"><q cite="/pages/news">Quote</q></blockquote>"#,
        r#"<pre><code>fn main()</code><kbd>Ctrl</kbd><samp>ok</samp><var>x</var></pre>"#,
        r#"<p><strong>s</strong><em>e</em><b>b</b><i>i</i><u>u</u><s>s</s><del cite="/a" datetime="2026-01-01">d</del><ins datetime="2026-01-02">i</ins><sub>1</sub><sup>2</sup><small>sm</small><mark>mk</mark><abbr title="AC">AC</abbr><cite>C</cite><time datetime="2026-01-01">Jan</time><wbr><br><hr></p>"#,
        r#"<details open=""><summary>More</summary><address>Addr</address></details>"#,
        r#"<video src="/v.mp4" poster="data:image/jpeg;base64,/9j/4AAQ" controls="" muted="" playsinline="" preload="metadata"><track src="/en.vtt" kind="subtitles" srclang="en" label="EN" default=""></video>"#,
        r#"<audio src="/a.mp3" controls="" loop=""></audio></section><aside><nav>N</nav></aside></main><footer>F</footer></article>"#,
    );

    let out = sanitize_html_content(html);
    for expected in [
        "<article", "<header>", "<h1>H1</h1>", "<h6>H6</h6>", "<figure>", "<picture>",
        "<figcaption>Cap</figcaption>", "<dl><dt>Term</dt><dd>Def</dd></dl>",
        r#"<ol start="2""#, r#"<table border="1""#, "<caption>Cap</caption>",
        r#"<blockquote cite="https://altered.re">"#, "<pre><code>fn main()</code>",
        "<details", "<summary>More</summary>", "<video", "data:image/jpeg;base64,/9j/4AAQ",
        "<track", "<audio", "<aside><nav>N</nav></aside>", "<footer>F</footer>",
    ] {
        assert!(
            out.contains(expected),
            "expected preserved markup '{expected}', got: {out}"
        );
    }
}

#[test]
fn blocks_entity_encoded_xss_and_iframe_srcdoc_and_deduplicates_rel() {
    let html = concat!(
        r#"<a href="&#106;avascript:alert(1)">e1</a>"#,
        r#"<a href="&#x6a;avascript:alert(1)">e2</a>"#,
        r#"<a href="https://altered.re" target="_blank" rel="noopener">dedup</a>"#,
        r#"<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" onclick="alert(1)" srcdoc="<script>alert(1)</script>"></iframe>"#,
        "<img src=\"data:image/png;base64,iVBOR\nw0KGgo=\" alt=\"multiline\">",
    );

    let out = sanitize_html_content(html);
    assert!(!out.to_ascii_lowercase().contains("javascript:"));
    assert!(!out.to_ascii_lowercase().contains("onclick"));
    assert!(!out.to_ascii_lowercase().contains("srcdoc"));
    assert!(out.contains(r#"rel="noopener noreferrer""#));
    assert!(!out.contains(r#"rel="noopener noopener"#));
    assert!(out.contains("youtube.com/embed/dQw4w9WgXcQ"));
    assert!(out.contains("data:image/png;base64,"));
}

#[test]
fn strips_inline_css_position_and_z_index_ui_redressing() {
    let html = r#"<p style="position:fixed;top:0;left:0;width:100%;height:100%;z-index:99999;background:red">overlay</p>"#;
    let out = sanitize_html_content(html);
    assert!(!out.to_ascii_lowercase().contains("position"), "got: {out}");
    assert!(!out.to_ascii_lowercase().contains("z-index"), "got: {out}");
    assert!(out.contains("background: red"), "benign styles should remain, got: {out}");

    let rules = Default::default();
    for payload in [
        "position: fixed; z-index: 99999; text-align: center",
        "POSITION: sticky; Z-INDEX: 10; font-weight: bold",
        "pos/**/ition: absolute; z-in/**/dex: 500; margin: 4px",
    ] {
        let cleaned = sanitize_inline_style(payload, &rules);
        assert!(
            !cleaned.to_ascii_lowercase().contains("position")
                && !cleaned.to_ascii_lowercase().contains("z-index"),
            "must strip position & z-index for '{payload}', got: '{cleaned}'"
        );
    }
    assert_eq!(
        sanitize_inline_style("position: fixed; text-align: center", &rules),
        "text-align: center"
    );
}


