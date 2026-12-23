//! AlteredCore rich-content HTML sanitization, shortcode expansion, FeaturePolicy link stripping,
//! and bilingual (FR/EN) inline-styled newsletter email generation.
//!
//! Faithfully ports:
//! - `admin/includes/content-sanitize.php` -> [`sanitize`]
//! - `includes/shortcodes.php` + `data/tinymce_shortcodes.json` + `FeaturePolicy::sanitizeHtmlLinks`
//!   -> [`shortcodes`]
//! - `design-system/php/ui.php` (`ac_icon`, `dsResolveIcon`, `dsToken`) -> [`icons`], [`newsletter::palette`]
//! - `includes/newsletter_email.php` -> [`newsletter`]
//!
//! # Quick Start
//!
//! ```rust
//! use content_html::{
//!     ShortcodeContext, SlugBlocklistPolicy, render_shortcodes, sanitize_html_content,
//! };
//!
//! let clean = sanitize_html_content(r#"<p onclick="alert(1)">Hello [btn url="/pages/cards" text="Cards"]</p>"#);
//! assert!(!clean.contains("onclick"));
//!
//! let policy = SlugBlocklistPolicy::new(["decks"]);
//! let ctx = ShortcodeContext::default().with_policy(&policy);
//! let html = render_shortcodes(&clean, &ctx);
//! assert!(html.contains(r#"href="/pages/cards""#));
//! ```

pub mod error;
pub mod html_util;
pub mod icons;
pub mod newsletter;
pub mod sanitize;
pub mod shortcodes;
pub mod svg;

mod dom;

pub use crate::error::ContentHtmlError;
pub use crate::html_util::{
    decode_html_entities, escape_go_template, escape_html, escape_html_strict, newsletter_h,
    raw_url_encode, youtube_video_id,
};
pub use crate::icons::{IconRegistry, render_icon};
pub use crate::newsletter::{
    BilingualNewsletter, NEWSLETTER_CONTENT_WIDTH, NEWSLETTER_DISCORD_URL, NEWSLETTER_FAN_BADGE,
    NewsletterArticle, NewsletterBuildRequest, NewsletterConfig, NewsletterLang,
    NewsletterLatestItem, NewsletterPalette, RenderedNewsletter, build_bilingual_newsletter,
    build_newsletter_email, ds_token, format_newsletter_date, render_newsletter_content,
};
pub use crate::sanitize::{
    CompiledStyleStripRules, DEFAULT_BLACK_COLOR_RULE, HtmlSanitizer, SanitizeOptions, UrlContext,
    decode_css_escapes, normalize_style_rule_pattern, sanitize_html_content,
    sanitize_html_content_with_options, sanitize_html_url, sanitize_inline_style, sanitize_srcset,
};
pub use crate::shortcodes::{
    AllowAllPolicy, FeatureLinkPolicy, FnLinkPolicy, ShortcodeCatalog, ShortcodeContext,
    ShortcodeDefinition, ShortcodeHandler, ShortcodeInvocation, ShortcodeParam, ShortcodeRegistry,
    ShortcodeSelectItem, SlugBlocklistPolicy, extract_url_page_slug, is_safe_shortcode_url,
    parse_shortcode_attrs, render_shortcodes, sanitize_html_links, validate_shortcode_definition,
};
pub use crate::svg::{DEFAULT_MAX_SVG_BYTES, validate_svg_bytes, validate_svg_upload};
