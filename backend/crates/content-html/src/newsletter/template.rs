//! Bilingual (FR/EN) full XHTML newsletter email document builder and date formatter mirroring
//! `includes/newsletter_email.php`.

use std::fmt::Write as _;

use chrono::{DateTime, Datelike, NaiveDate, NaiveDateTime, Utc};
use url::Url;

use crate::error::ContentHtmlError;
use crate::html_util::{escape_go_template, newsletter_h, raw_url_encode, youtube_video_id};
use crate::newsletter::content::{
    newsletter_abs_url, newsletter_site_link, render_newsletter_content,
};
use crate::newsletter::{
    BilingualNewsletter, NEWSLETTER_CONTENT_WIDTH, NewsletterArticle, NewsletterBuildRequest,
    NewsletterConfig, NewsletterLang, NewsletterLatestItem, RenderedNewsletter,
};

const FR_MONTHS: [&str; 12] = [
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
];

const EN_MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

struct NewsletterTexts<'a> {
    tagline: &'a str,
    read_online: &'static str,
    latest: &'static str,
    view_all: &'static str,
    read_more: &'static str,
    news: &'static str,
    cards: &'static str,
    decks: &'static str,
    events: &'static str,
    play: &'static str,
    disclaimer: &'static str,
    privacy: &'static str,
    unsubscribe: &'static str,
}

fn texts_for(lang: NewsletterLang, config: &NewsletterConfig) -> NewsletterTexts<'_> {
    match lang {
        NewsletterLang::En => NewsletterTexts {
            tagline: config.tagline_en.as_str(),
            read_online: "Read on the website",
            latest: "Latest news",
            view_all: "View all",
            read_more: "Read more",
            news: "News",
            cards: "Cards",
            decks: "Decks",
            events: "Events",
            play: "Play",
            disclaimer: "Altered Re:Union is an unofficial community website and is not affiliated with Equinox.",
            privacy: "Privacy",
            unsubscribe: "Unsubscribe",
        },
        NewsletterLang::Fr => NewsletterTexts {
            tagline: config.tagline_fr.as_str(),
            read_online: "Lire sur le site",
            latest: "Dernières actus",
            view_all: "Tout voir",
            read_more: "Lire la suite",
            news: "Actus",
            cards: "Cartes",
            decks: "Decks",
            events: "Événements",
            play: "Jouer",
            disclaimer: "Altered Re:Union est un site communautaire non officiel, sans lien avec Equinox.",
            privacy: "Confidentialité",
            unsubscribe: "Se désinscrire",
        },
    }
}

/// Format a news publication date in the email's language:
/// - FR: `"2 janvier 2026"`
/// - EN: `"Jan 2, 2026"`
///
/// Mirrors `newsletterFormatDate()` in `includes/newsletter_email.php`.
pub fn format_newsletter_date(date: &str, lang: NewsletterLang) -> Result<String, ContentHtmlError> {
    let trimmed = date.trim();
    if trimmed.is_empty() {
        return Err(ContentHtmlError::InvalidDate(date.to_string()));
    }

    let naive_date = parse_flexible_date(trimmed)
        .ok_or_else(|| ContentHtmlError::InvalidDate(date.to_string()))?;

    let day = naive_date.day();
    let month_idx = (naive_date.month() - 1) as usize;
    let year = naive_date.year();

    Ok(match lang {
        NewsletterLang::Fr => format!("{day} {} {year}", FR_MONTHS[month_idx]),
        NewsletterLang::En => format!("{} {day}, {year}", EN_MONTHS[month_idx]),
    })
}

fn parse_flexible_date(s: &str) -> Option<NaiveDate> {
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return Some(dt.date_naive());
    }
    if let Ok(dt) = DateTime::parse_from_rfc2822(s) {
        return Some(dt.date_naive());
    }
    for fmt in [
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M",
    ] {
        if let Ok(dt) = NaiveDateTime::parse_from_str(s, fmt) {
            return Some(dt.date());
        }
    }
    if let Ok(d) = NaiveDate::parse_from_str(s, "%Y-%m-%d") {
        return Some(d);
    }
    None
}

/// Build the canonical article URL with `?lang=`.
pub fn newsletter_article_url(
    id: i64,
    slug: Option<&str>,
    lang: NewsletterLang,
    config: &NewsletterConfig,
) -> String {
    let rel = match slug.map(str::trim).filter(|s| !s.is_empty()) {
        Some(slug) => format!("pages/news-detail?slug={}", raw_url_encode(slug)),
        None => format!("pages/news-detail?id={id}"),
    };
    newsletter_site_link(&rel, lang, &config.site_url, &config.base_path)
}

/// Resolve the hero/tile image of a news item: its YouTube thumbnail if `youtube_url` has a valid
/// video ID, otherwise its absolute `image` URL, or `None`.
pub fn newsletter_news_image(
    image: Option<&str>,
    youtube_url: Option<&str>,
    config: &NewsletterConfig,
) -> Option<String> {
    if let Some(yt_raw) = youtube_url.map(str::trim).filter(|s| !s.is_empty())
        && let Some(yt_id) = youtube_video_id(yt_raw)
    {
        return Some(format!("https://img.youtube.com/vi/{yt_id}/hqdefault.jpg"));
    }
    image
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|img| newsletter_abs_url(img, &config.site_url, &config.base_path))
}

/// Build a single-language full HTML newsletter email document.
///
/// Mirrors `newsletterEmailHtml()` in `includes/newsletter_email.php`.
pub fn build_newsletter_email(
    req: &NewsletterBuildRequest,
    config: &NewsletterConfig,
) -> Result<String, ContentHtmlError> {
    let site_url = config.site_url.trim().trim_end_matches('/');
    if site_url.is_empty() {
        return Err(ContentHtmlError::InvalidUrl(
            "NewsletterConfig.site_url must not be empty".to_string(),
        ));
    }
    let parsed_site = Url::parse(site_url)
        .map_err(|e| ContentHtmlError::InvalidUrl(format!("invalid site_url '{site_url}': {e}")))?;
    let site_host = parsed_site
        .host_str()
        .filter(|h| !h.is_empty())
        .ok_or_else(|| {
            ContentHtmlError::InvalidUrl(format!("site_url '{site_url}' has no host"))
        })?;

    let lang = req.lang;
    let t = texts_for(lang, config);
    let p = &config.palette;

    let title = req.article.title_for(lang);
    let excerpt = req.article.excerpt_for(lang);
    let content = render_newsletter_content(req.article.content_for(lang), config);
    let url = newsletter_article_url(
        req.article.id,
        req.article.slug.as_deref(),
        lang,
        config,
    );
    let image = newsletter_news_image(
        req.article.image.as_deref(),
        req.article.youtube_url.as_deref(),
        config,
    );
    let logo = config
        .logo_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let unsub = if req.preview {
        "#"
    } else {
        "{{ UnsubscribeURL }}"
    };
    let track = if req.preview { "" } else { "{{ TrackView }}" };

    let home_link = newsletter_site_link("", lang, site_url, &config.base_path);
    let news_link = newsletter_site_link("pages/news", lang, site_url, &config.base_path);
    let cards_link = newsletter_site_link("pages/cards", lang, site_url, &config.base_path);
    let decks_link = newsletter_site_link("pages/decks", lang, site_url, &config.base_path);
    let events_link = newsletter_site_link("pages/events", lang, site_url, &config.base_path);
    let privacy_link = newsletter_site_link("pages/privacy", lang, site_url, &config.base_path);
    let font_url = newsletter_abs_url(
        "design-system/fonts/figtree/figtree-latin-wght-normal.woff2",
        site_url,
        &config.base_path,
    );
    let fan_badge_url = newsletter_abs_url(&config.fan_badge_path, site_url, &config.base_path);

    let footer_links: [(&str, &str); 7] = [
        (&home_link, site_host),
        (&news_link, t.news),
        (&cards_link, t.cards),
        (&decks_link, t.decks),
        (&events_link, t.events),
        ("https://boardgamearena.com/gamepanel?game=altered", t.play),
        (&config.discord_url, "Discord"),
    ];

    let year = config
        .copyright_year
        .unwrap_or_else(|| Utc::now().year());

    let mut html = String::with_capacity(8192 + content.len());

    // Head & responsive CSS
    let _ = write!(
        html,
        concat!(
            "<!DOCTYPE html PUBLIC \"-//W3C//DTD XHTML 1.0 Transitional//EN\" \"http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd\">\n",
            "<html xmlns=\"http://www.w3.org/1999/xhtml\" xmlns:v=\"urn:schemas-microsoft-com:vml\" xmlns:o=\"urn:schemas-microsoft-com:office:office\" lang=\"{lang}\">\n",
            "<head>\n",
            "<meta charset=\"utf-8\">\n",
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n",
            "<meta http-equiv=\"X-UA-Compatible\" content=\"IE=edge\">\n",
            "<meta name=\"x-apple-disable-message-reformatting\">\n",
            "<meta name=\"color-scheme\" content=\"light\">\n",
            "<meta name=\"supported-color-schemes\" content=\"light\">\n",
            "<title>{title}</title>\n",
            "<!--[if gte mso 9]>\n",
            "<xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>\n",
            "<style>table, td {{ border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }} body, table, td, p, a, span, h1, h2, h3, h4, li {{ font-family: 'Segoe UI', Arial, sans-serif !important; }}</style>\n",
            "<![endif]-->\n",
            "<style>\n",
            "  /* The site font, for the clients that load web fonts (Apple Mail, iOS); the others use the fallbacks of the stack. */\n",
            "  @font-face {{ font-family: 'Figtree'; font-style: normal; font-weight: 300 900; src: url('{font_url}') format('woff2'); }}\n",
            "  html, body {{ margin: 0 !important; padding: 0 !important; width: 100% !important; }}\n",
            "  body {{ background-color: {bg}; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }}\n",
            "  table {{ border-spacing: 0; }}\n",
            "  td {{ padding: 0; }}\n",
            "  img {{ border: 0; line-height: 100%; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }}\n",
            "  a {{ color: {primary}; }}\n",
            "  a[x-apple-data-detectors] {{ color: inherit !important; text-decoration: none !important; }}\n",
            "  @media only screen and (max-width: 620px) {{\n",
            "    .container {{ width: 100% !important; max-width: 100% !important; }}\n",
            "    .gutter {{ padding-left: 12px !important; padding-right: 12px !important; }}\n",
            "    .pad {{ padding-left: 18px !important; padding-right: 18px !important; }}\n",
            "    .thumb {{ width: 96px !important; }}\n",
            "    .thumb img {{ width: 96px !important; height: 54px !important; }}\n",
            "    .hide-mobile {{ display: none !important; }}\n",
            "  }}\n",
            "</style>\n",
            "</head>\n",
            "<body style=\"margin:0; padding:0; background-color:{bg}; font-family:{font}; color:{text};\">\n\n"
        ),
        lang = lang.as_str(),
        title = newsletter_h(title),
        font_url = newsletter_h(&font_url),
        bg = p.bg,
        primary = p.primary,
        font = p.font,
        text = p.text,
    );

    // Optional preheader excerpt
    if !excerpt.is_empty() {
        let padding = "&nbsp;&#847;&zwnj;".repeat(30);
        let _ = write!(
            html,
            "<div style=\"display:none; font-size:1px; line-height:1px; max-height:0; max-width:0; opacity:0; overflow:hidden; mso-hide:all; color:{bg};\">{excerpt}{padding}</div>\n\n",
            bg = p.bg,
            excerpt = newsletter_h(excerpt),
        );
    }

    // Outer wrapper & header
    let _ = write!(
        html,
        concat!(
            "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" bgcolor=\"{bg}\" style=\"background-color:{bg};\">\n",
            "  <tr>\n",
            "    <td align=\"center\" class=\"gutter\" style=\"padding:24px 12px 32px 12px;\">\n\n",
            "      <!--[if (gte mso 9)|(IE)]><table role=\"presentation\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" align=\"center\"><tr><td><![endif]-->\n",
            "      <table role=\"presentation\" class=\"container\" width=\"600\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" align=\"center\" bgcolor=\"{surface}\" style=\"width:600px; max-width:600px; background-color:{surface}; border:1px solid {border}; border-radius:12px;\">\n\n",
            "        <!-- Header -->\n",
            "        <tr>\n",
            "          <td bgcolor=\"{primary}\" style=\"background-color:{primary}; height:5px; line-height:5px; font-size:0; border-radius:12px 12px 0 0;\">&nbsp;</td>\n",
            "        </tr>\n",
            "        <tr>\n",
            "          <td class=\"pad\" style=\"padding:16px 28px; border-bottom:1px solid {border};\">\n",
            "            <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\">\n",
            "              <tr>\n"
        ),
        bg = p.bg,
        surface = p.surface,
        border = p.border,
        primary = p.primary,
    );

    if let Some(logo_rel) = logo {
        let logo_url = newsletter_abs_url(logo_rel, site_url, &config.base_path);
        let _ = write!(
            html,
            concat!(
                "                <td width=\"36\" valign=\"middle\" style=\"padding-right:12px;\">\n",
                "                  <a href=\"{home}\"><img src=\"{logo}\" width=\"36\" height=\"36\" alt=\"{site}\" style=\"display:block; width:36px; height:36px; border-radius:18px;\"></a>\n",
                "                </td>\n"
            ),
            home = newsletter_h(&home_link),
            logo = newsletter_h(&logo_url),
            site = newsletter_h(&config.site_name),
        );
    }

    let _ = write!(
        html,
        concat!(
            "                <td valign=\"middle\">\n",
            "                  <a href=\"{home}\" style=\"font-size:17px; line-height:20px; font-weight:800; letter-spacing:-0.01em; color:{text}; text-decoration:none;\">{site}</a>\n"
        ),
        home = newsletter_h(&home_link),
        text = p.text,
        site = newsletter_h(&config.site_name),
    );

    if !t.tagline.is_empty() {
        let _ = writeln!(
            html,
            "                  <div class=\"hide-mobile\" style=\"font-size:11px; line-height:14px; color:{muted};\">{tagline}</div>",
            muted = p.muted,
            tagline = newsletter_h(t.tagline),
        );
    }

    let _ = write!(
        html,
        concat!(
            "                </td>\n",
            "                <td valign=\"middle\" align=\"right\" style=\"font-size:11px; line-height:14px; color:{muted}; white-space:nowrap;\">\n",
            "                  <a href=\"{url}\" style=\"color:{muted}; text-decoration:underline;\">{read_online}</a>\n",
            "                </td>\n",
            "              </tr>\n",
            "            </table>\n",
            "          </td>\n",
            "        </tr>\n\n"
        ),
        muted = p.muted,
        url = newsletter_h(&url),
        read_online = newsletter_h(t.read_online),
    );

    // Article body
    let _ = write!(
        html,
        concat!(
            "        <!-- Article -->\n",
            "        <tr>\n",
            "          <td class=\"pad\" style=\"padding:28px 28px 8px 28px; font-size:15px; line-height:23px; color:{text};\">\n"
        ),
        text = p.text,
    );

    if let Some(img_url) = image {
        let _ = writeln!(
            html,
            "            <a href=\"{url}\" style=\"display:block; margin-bottom:20px;\"><img src=\"{img}\" width=\"{w}\" alt=\"{title}\" style=\"display:block; width:100%; max-width:{w}px; height:auto; border:0; border-radius:8px;\"></a>",
            url = newsletter_h(&url),
            img = newsletter_h(&img_url),
            w = NEWSLETTER_CONTENT_WIDTH,
            title = newsletter_h(title),
        );
    }

    let _ = write!(
        html,
        concat!(
            "            <h1 style=\"margin:0 0 18px 0; font-size:24px; line-height:30px; font-weight:800; letter-spacing:-0.01em; color:{text};\">\n",
            "              <span style=\"display:inline-block; border-left:4px solid {primary}; padding-left:12px;\">{title}</span>\n",
            "            </h1>\n",
            "            {content}\n",
            "          </td>\n",
            "        </tr>\n\n"
        ),
        text = p.text,
        primary = p.primary,
        title = newsletter_h(title),
        content = content,
    );

    // Optional latest news tiles
    if !req.latest.is_empty() {
        let _ = write!(
            html,
            concat!(
                "        <!-- Latest news -->\n",
                "        <tr>\n",
                "          <td class=\"pad\" style=\"padding:20px 28px 8px 28px;\">\n",
                "            <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"border-top:1px solid {border};\">\n",
                "              <tr>\n",
                "                <td align=\"left\" valign=\"bottom\" style=\"padding:22px 0 12px 0;\">\n",
                "                  <span style=\"display:inline-block; border-left:4px solid {primary}; padding-left:10px; font-size:17px; line-height:20px; font-weight:800; color:{text};\">{latest}</span>\n",
                "                </td>\n",
                "                <td align=\"right\" valign=\"bottom\" style=\"padding:22px 0 12px 0;\">\n",
                "                  <a href=\"{news_link}\" style=\"font-size:12px; font-weight:700; color:{primary}; text-decoration:none;\">{view_all} &rarr;</a>\n",
                "                </td>\n",
                "              </tr>\n",
                "            </table>\n"
            ),
            border = p.border,
            primary = p.primary,
            text = p.text,
            latest = newsletter_h(t.latest),
            news_link = newsletter_h(&news_link),
            view_all = newsletter_h(t.view_all),
        );

        let last_idx = req.latest.len() - 1;
        for (i, item) in req.latest.iter().enumerate() {
            let item_url = newsletter_article_url(item.id, item.slug.as_deref(), lang, config);
            let item_title = item.title_for(lang);
            let item_cat = item.category_for(lang);
            let item_img = newsletter_news_image(
                item.image.as_deref(),
                item.youtube_url.as_deref(),
                config,
            );
            let date_raw = item
                .published_at
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    item.created_at
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                });
            let date_fmt = match date_raw {
                Some(raw) => format_newsletter_date(raw, lang)?,
                None => String::new(),
            };
            let mb = if i < last_idx {
                " margin-bottom:10px;"
            } else {
                ""
            };

            let _ = write!(
                html,
                concat!(
                    "            <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"border:1px solid {border}; border-radius:8px;{mb}\">\n",
                    "              <tr>\n"
                ),
                border = p.border,
                mb = mb,
            );

            if let Some(img_url) = item_img {
                let _ = write!(
                    html,
                    concat!(
                        "                <td class=\"thumb\" width=\"120\" valign=\"top\" style=\"padding:10px 0 10px 10px;\">\n",
                        "                  <a href=\"{item_url}\" style=\"display:block;\"><img src=\"{img}\" width=\"120\" height=\"68\" alt=\"{item_title}\" style=\"display:block; width:120px; height:68px; object-fit:cover; border-radius:6px;\"></a>\n",
                        "                </td>\n"
                    ),
                    item_url = newsletter_h(&item_url),
                    img = newsletter_h(&img_url),
                    item_title = newsletter_h(item_title),
                );
            }

            let _ = write!(
                html,
                concat!(
                    "                <td valign=\"top\" style=\"padding:10px 12px 10px 14px;\">\n",
                    "                  <table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\">\n",
                    "                    <tr>\n"
                )
            );

            if !item_cat.is_empty() {
                let _ = writeln!(
                    html,
                    "                      <td bgcolor=\"{primary}\" style=\"background-color:{primary}; border-radius:4px; padding:2px 7px; font-size:10px; line-height:14px; font-weight:700; letter-spacing:0.04em; text-transform:uppercase; color:{on_primary}; white-space:nowrap;\">{cat}</td>",
                    primary = p.primary,
                    on_primary = p.on_primary,
                    cat = newsletter_h(item_cat),
                );
            }

            let date_pad = if !item_cat.is_empty() {
                "padding-left:8px; "
            } else {
                ""
            };
            let _ = write!(
                html,
                concat!(
                    "                      <td style=\"{date_pad}font-size:11px; line-height:14px; color:{muted}; white-space:nowrap;\">{date}</td>\n",
                    "                    </tr>\n",
                    "                  </table>\n",
                    "                  <p style=\"margin:6px 0 4px 0; font-size:14px; line-height:19px; font-weight:700; color:{text};\">\n",
                    "                    <a href=\"{item_url}\" style=\"color:{text}; text-decoration:none;\">{item_title}</a>\n",
                    "                  </p>\n",
                    "                  <a href=\"{item_url}\" style=\"font-size:12px; font-weight:700; color:{primary}; text-decoration:none;\">{read_more} &rarr;</a>\n",
                    "                </td>\n",
                    "              </tr>\n",
                    "            </table>\n"
                ),
                date_pad = date_pad,
                muted = p.muted,
                date = newsletter_h(&date_fmt),
                text = p.text,
                item_url = newsletter_h(&item_url),
                item_title = newsletter_h(item_title),
                primary = p.primary,
                read_more = newsletter_h(t.read_more),
            );
        }

        html.push_str("          </td>\n        </tr>\n\n");
    }

    // Spacer & Footer
    let _ = write!(
        html,
        concat!(
            "        <tr><td style=\"height:24px; line-height:24px; font-size:0;\">&nbsp;</td></tr>\n\n",
            "        <!-- Footer -->\n",
            "        <tr>\n",
            "          <td class=\"pad\" bgcolor=\"{subtle}\" style=\"background-color:{subtle}; border-top:1px solid {border}; border-radius:0 0 12px 12px; padding:20px 28px 22px 28px;\">\n",
            "            <table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\">\n",
            "              <tr>\n",
            "                <td align=\"center\" style=\"padding-bottom:12px; font-size:13px; line-height:22px;\">\n"
        ),
        subtle = p.subtle,
        border = p.border,
    );

    for (i, (href, label)) in footer_links.iter().enumerate() {
        if i > 0 {
            let _ = write!(
                html,
                "                  <span style=\"color:{dot};\">&nbsp;&middot;&nbsp;</span>",
                dot = p.dot
            );
        } else {
            html.push_str("                  ");
        }
        let _ = writeln!(
            html,
            "<a href=\"{href}\" style=\"color:{text_2}; font-weight:700; text-decoration:none;\">{label}</a>",
            href = newsletter_h(href),
            text_2 = p.text_2,
            label = newsletter_h(label),
        );
    }

    let _ = write!(
        html,
        concat!(
            "                </td>\n",
            "              </tr>\n",
            "              <tr>\n",
            "                <td align=\"center\" style=\"padding-bottom:10px;\">\n",
            "                  <img src=\"{badge}\" width=\"100\" height=\"32\" alt=\"Altered Fan Content\" style=\"display:block; width:100px; height:32px;\">\n",
            "                </td>\n",
            "              </tr>\n",
            "              <tr>\n",
            "                <td align=\"center\" style=\"font-size:11px; line-height:17px; color:{muted};\">\n",
            "                  {disclaimer}<br>\n",
            "                  &copy; {year} {site}\n",
            "                  &nbsp;&middot;&nbsp; <a href=\"{privacy_link}\" style=\"color:{muted};\">{privacy}</a>\n",
            "                  &nbsp;&middot;&nbsp; <a href=\"{unsub}\" style=\"color:{muted};\">{unsubscribe}</a>\n",
            "                </td>\n",
            "              </tr>\n",
            "            </table>\n",
            "          </td>\n",
            "        </tr>\n\n",
            "      </table>\n",
            "      <!--[if (gte mso 9)|(IE)]></td></tr></table><![endif]-->\n\n",
            "    </td>\n",
            "  </tr>\n",
            "</table>\n",
            "{track}\n\n",
            "</body>\n",
            "</html>\n"
        ),
        badge = newsletter_h(&fan_badge_url),
        muted = p.muted,
        disclaimer = newsletter_h(t.disclaimer),
        year = year,
        site = newsletter_h(&config.site_name),
        privacy_link = newsletter_h(&privacy_link),
        privacy = newsletter_h(t.privacy),
        unsub = unsub,
        unsubscribe = newsletter_h(t.unsubscribe),
        track = track,
    );

    Ok(html)
}

/// Build both French (`fr`) and English (`en`) newsletter emails for an article in one call.
pub fn build_bilingual_newsletter(
    article: &NewsletterArticle,
    latest: &[NewsletterLatestItem],
    preview: bool,
    config: &NewsletterConfig,
) -> Result<BilingualNewsletter, ContentHtmlError> {
    let build_one = |lang: NewsletterLang| -> Result<RenderedNewsletter, ContentHtmlError> {
        let req = NewsletterBuildRequest {
            article: article.clone(),
            latest: latest.to_vec(),
            lang,
            preview,
        };
        let subject = article.title_for(lang).to_string();
        let escaped_subject = escape_go_template(&subject);
        let html = build_newsletter_email(&req, config)?;
        Ok(RenderedNewsletter {
            lang,
            subject,
            escaped_subject,
            html,
        })
    };

    Ok(BilingualNewsletter {
        fr: build_one(NewsletterLang::Fr)?,
        en: build_one(NewsletterLang::En)?,
    })
}
