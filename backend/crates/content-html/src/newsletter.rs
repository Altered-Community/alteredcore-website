//! Bilingual (FR/EN) inline-styled HTML newsletter email builder matching
//! `includes/newsletter_email.php`.

pub mod content;
pub mod palette;
pub mod template;

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

pub use self::content::{
    CONTENT_TAG_STYLES, newsletter_abs_url, newsletter_button, newsletter_is_safe_url,
    newsletter_rel_path, newsletter_site_link, render_newsletter_content,
};
pub use self::palette::{NewsletterPalette, ds_token};
pub use self::template::{
    build_bilingual_newsletter, build_newsletter_email, format_newsletter_date,
    newsletter_article_url, newsletter_news_image,
};

/// Default Discord invite linked in the newsletter footer.
pub const NEWSLETTER_DISCORD_URL: &str = "https://discord.gg/pSA9HxB7Ky";

/// Default "Altered Fan Content" badge relative path.
pub const NEWSLETTER_FAN_BADGE: &str = "uploads/editor/20260514_085456_96ed3e02.png";

/// Inner width of the newsletter email body (`600px` card minus `2 x 28px` padding).
pub const NEWSLETTER_CONTENT_WIDTH: u32 = 544;

/// Supported newsletter email languages.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NewsletterLang {
    En,
    Fr,
}

impl NewsletterLang {
    /// Parse a language code matching PHP (`"fr"` -> `Fr`, anything else -> `En`).
    pub fn from_code(code: &str) -> Self {
        if code.eq_ignore_ascii_case("fr") {
            Self::Fr
        } else {
            Self::En
        }
    }

    /// Lowercase ISO 639-1 code (`"en"` or `"fr"`).
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::En => "en",
            Self::Fr => "fr",
        }
    }
}

/// Site-level settings and visual palette for rendering newsletter emails.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NewsletterConfig {
    /// Absolute site base URL without trailing slash (e.g. `"https://altered.re"`).
    pub site_url: String,
    /// Optional subpath prefix (equivalent to PHP `BASE_URL`, e.g. `""` or `"/altered"`).
    #[serde(default)]
    pub base_path: String,
    /// Site display name (e.g. `"Altered Re:Union"`).
    pub site_name: String,
    /// English footer/header tagline (`footer_tagline_en`).
    #[serde(default)]
    pub tagline_en: String,
    /// French footer/header tagline (`footer_tagline_fr`).
    #[serde(default)]
    pub tagline_fr: String,
    /// Optional site logo path (`logo_path`, relative or absolute).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub logo_path: Option<String>,
    /// Discord invite URL linked in the footer.
    #[serde(default = "default_discord_url")]
    pub discord_url: String,
    /// Relative or absolute path of the Fan Content badge image.
    #[serde(default = "default_fan_badge")]
    pub fan_badge_path: String,
    /// Design-system light-theme color & font palette.
    #[serde(default)]
    pub palette: NewsletterPalette,
    /// Optional explicit copyright year (defaults to current UTC year when `None`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub copyright_year: Option<i32>,
    /// Optional website root directory for probing local image widths (Outlook `width` attribute).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub uploads_root: Option<PathBuf>,
}

fn default_discord_url() -> String {
    NEWSLETTER_DISCORD_URL.to_string()
}

fn default_fan_badge() -> String {
    NEWSLETTER_FAN_BADGE.to_string()
}

impl NewsletterConfig {
    /// Construct a minimal config with default light palette, Discord URL, and Fan Content badge.
    pub fn new(site_url: impl Into<String>, site_name: impl Into<String>) -> Self {
        Self {
            site_url: site_url.into(),
            base_path: String::new(),
            site_name: site_name.into(),
            tagline_en: String::new(),
            tagline_fr: String::new(),
            logo_path: None,
            discord_url: default_discord_url(),
            fan_badge_path: default_fan_badge(),
            palette: NewsletterPalette::default(),
            copyright_year: None,
            uploads_root: None,
        }
    }
}

/// Primary news article payload (both languages) used to render a newsletter email.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct NewsletterArticle {
    pub id: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slug: Option<String>,
    pub title_en: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_fr: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub excerpt_en: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub excerpt_fr: Option<String>,
    pub content_en: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content_fr: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub youtube_url: Option<String>,
}

impl NewsletterArticle {
    /// Localized title (falls back to `title_en` when `title_fr` is absent or empty).
    pub fn title_for(&self, lang: NewsletterLang) -> &str {
        match lang {
            NewsletterLang::Fr => self
                .title_fr
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or(&self.title_en),
            NewsletterLang::En => &self.title_en,
        }
    }

    /// Localized preheader excerpt (does not cross-fallback, matching PHP line 426).
    pub fn excerpt_for(&self, lang: NewsletterLang) -> &str {
        match lang {
            NewsletterLang::Fr => self.excerpt_fr.as_deref().unwrap_or(""),
            NewsletterLang::En => self.excerpt_en.as_deref().unwrap_or(""),
        }
    }

    /// Localized HTML content (falls back to `content_en` when `content_fr` is absent or empty).
    pub fn content_for(&self, lang: NewsletterLang) -> &str {
        match lang {
            NewsletterLang::Fr => self
                .content_fr
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or(&self.content_en),
            NewsletterLang::En => &self.content_en,
        }
    }
}

/// Summary row for one of the "Latest news" tiles below the main article.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct NewsletterLatestItem {
    pub id: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slug: Option<String>,
    pub title_en: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_fr: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category_en: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category_fr: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub youtube_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
}

impl NewsletterLatestItem {
    /// Localized title (falls back to `title_en`).
    pub fn title_for(&self, lang: NewsletterLang) -> &str {
        match lang {
            NewsletterLang::Fr => self
                .title_fr
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or(&self.title_en),
            NewsletterLang::En => &self.title_en,
        }
    }

    /// Localized category badge (falls back to `category_en`, then empty).
    pub fn category_for(&self, lang: NewsletterLang) -> &str {
        match lang {
            NewsletterLang::Fr => self
                .category_fr
                .as_deref()
                .filter(|s| !s.is_empty())
                .or_else(|| self.category_en.as_deref().filter(|s| !s.is_empty()))
                .unwrap_or(""),
            NewsletterLang::En => self.category_en.as_deref().unwrap_or(""),
        }
    }
}

/// Input request for [`build_newsletter_email`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NewsletterBuildRequest {
    pub article: NewsletterArticle,
    #[serde(default)]
    pub latest: Vec<NewsletterLatestItem>,
    pub lang: NewsletterLang,
    /// When `true`, replaces `{{ UnsubscribeURL }}` with `#` and omits `{{ TrackView }}` for
    /// in-browser admin preview.
    #[serde(default)]
    pub preview: bool,
}

/// Rendered single-language newsletter email together with its raw and Go-template-escaped subjects.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RenderedNewsletter {
    pub lang: NewsletterLang,
    pub subject: String,
    pub escaped_subject: String,
    pub html: String,
}

/// Rendered bilingual (`fr` + `en`) newsletter bundle.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BilingualNewsletter {
    pub fr: RenderedNewsletter,
    pub en: RenderedNewsletter,
}
