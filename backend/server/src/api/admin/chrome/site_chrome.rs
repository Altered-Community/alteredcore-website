use axum::Json;
use axum::body::Bytes;
use axum::http::StatusCode;
use content_html::sanitize_html_content;
use serde::Deserialize;
use serde_json::{Value, json};
use sql_macros::sql;
use sqlx::Row;

use crate::error::AppError;
use crate::state::HostState;

use super::super::{
    ADMIN_UPLOAD_IMAGE_EXTS, AdminRead, AdminReadDb, AdminWrite, AdminWriteDb, admin_error,
    admin_validation_error, asset_url, cap, is_safe_http_url, is_safe_url, parse_admin_json,
    safe_unlink_upload, section, validate_upload_path,
};

const DEFAULT_META_DESC_EN: &str = "Unofficial community website";
const DEFAULT_META_DESC_FR: &str = "Site communautaire non officiel";

const SITE_SETTING_TEXT_MAX_BYTES: usize = 65_535;
const SITE_NAME_MAX_CHARS: usize = 255;
const OG_IMAGE_MAX_CHARS: usize = 500;
const TWITTER_HANDLE_MAX_CHARS: usize = 100;

const BANNER_TITLE_MAX_CHARS: usize = 255;
const BANNER_SUBTITLE_MAX_CHARS: usize = 500;
const BANNER_BTN_LABEL_MAX_CHARS: usize = 100;
const BANNER_URL_MAX_CHARS: usize = 500;

// ---------------------------------------------------------------------------
// Site Settings
// ---------------------------------------------------------------------------

async fn build_settings_payload(state: &HostState) -> Value {
    let settings = state.settings.all().await;
    let site_name = settings
        .get("site_name")
        .filter(|s| !s.trim().is_empty())
        .cloned()
        .unwrap_or_else(|| state.config.site_name.clone());
    json!({
        "siteName": site_name,
        "defaultSiteName": state.config.site_name,
        "cookieConsentEn": settings.get("cookie_consent_en").cloned().unwrap_or_default(),
        "cookieConsentFr": settings.get("cookie_consent_fr").cloned().unwrap_or_default(),
        "metaDescriptionEn": settings.get("meta_description_en").cloned().unwrap_or_default(),
        "metaDescriptionFr": settings.get("meta_description_fr").cloned().unwrap_or_default(),
        "defaultMetaDescriptionEn": DEFAULT_META_DESC_EN,
        "defaultMetaDescriptionFr": DEFAULT_META_DESC_FR,
        "ogImage": settings.get("og_image").cloned().unwrap_or_default(),
        "twitterHandle": settings.get("twitter_handle").cloned().unwrap_or_default(),
    })
}

pub(super) async fn get_settings(
    admin: AdminRead<section::Settings>,
) -> Result<Json<Value>, AppError> {
    let payload = build_settings_payload(&admin.state).await;
    Ok(Json(payload))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SiteSettingsWritePayload {
    #[serde(default)]
    site_name: String,
    #[serde(default)]
    cookie_consent_en: String,
    #[serde(default)]
    cookie_consent_fr: String,
    #[serde(default)]
    meta_description_en: String,
    #[serde(default)]
    meta_description_fr: String,
    #[serde(default)]
    og_image: String,
    #[serde(default)]
    twitter_handle: String,
}

fn validate_site_settings(payload: &SiteSettingsWritePayload, errors: &mut Vec<String>) {
    let site_name = payload.site_name.trim();
    if site_name.chars().count() > SITE_NAME_MAX_CHARS {
        errors.push(format!(
            "Site name: {SITE_NAME_MAX_CHARS} characters at most."
        ));
    }
    if payload.cookie_consent_en.trim().len() > SITE_SETTING_TEXT_MAX_BYTES {
        errors.push(format!(
            "English cookie consent exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if payload.cookie_consent_fr.trim().len() > SITE_SETTING_TEXT_MAX_BYTES {
        errors.push(format!(
            "French cookie consent exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if payload.meta_description_en.trim().len() > SITE_SETTING_TEXT_MAX_BYTES {
        errors.push(format!(
            "English meta description exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if payload.meta_description_fr.trim().len() > SITE_SETTING_TEXT_MAX_BYTES {
        errors.push(format!(
            "French meta description exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
        ));
    }
    let og_image = payload.og_image.trim();
    if !og_image.is_empty() {
        if og_image.starts_with("//")
            || og_image.contains("..")
            || og_image
                .bytes()
                .any(|b| b <= 0x1f || b == 0x7f || b == b'\\')
            || (og_image.contains(':') && !is_safe_http_url(og_image))
        {
            errors.push(
                "Default OG image must be a relative asset path or a valid http(s) URL."
                    .to_string(),
            );
        } else if og_image.chars().count() > OG_IMAGE_MAX_CHARS {
            errors.push(format!(
                "Default OG image: {OG_IMAGE_MAX_CHARS} characters at most."
            ));
        }
    }
    if payload.twitter_handle.trim().chars().count() > TWITTER_HANDLE_MAX_CHARS {
        errors.push(format!(
            "Twitter handle: {TWITTER_HANDLE_MAX_CHARS} characters at most."
        ));
    }
}

pub(super) async fn save_settings(
    admin: AdminWrite<section::Settings, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: SiteSettingsWritePayload = parse_admin_json(&body)?;

    let mut errors = Vec::new();
    validate_site_settings(&payload, &mut errors);
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }
    let og_image = payload.og_image.trim();

    let pairs: &[(&str, Option<&str>)] = &[
        (
            "site_name",
            (!payload.site_name.trim().is_empty()).then_some(payload.site_name.trim()),
        ),
        (
            "cookie_consent_en",
            (!payload.cookie_consent_en.trim().is_empty())
                .then_some(payload.cookie_consent_en.trim()),
        ),
        (
            "cookie_consent_fr",
            (!payload.cookie_consent_fr.trim().is_empty())
                .then_some(payload.cookie_consent_fr.trim()),
        ),
        (
            "meta_description_en",
            (!payload.meta_description_en.trim().is_empty())
                .then_some(payload.meta_description_en.trim()),
        ),
        (
            "meta_description_fr",
            (!payload.meta_description_fr.trim().is_empty())
                .then_some(payload.meta_description_fr.trim()),
        ),
        ("og_image", (!og_image.is_empty()).then_some(og_image)),
        (
            "twitter_handle",
            (!payload.twitter_handle.trim().is_empty()).then_some(payload.twitter_handle.trim()),
        ),
    ];
    if let Err(err) = admin.state.settings.set_many(pairs).await {
        tracing::warn!(error = %err, "save site settings transaction failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save settings.",
            "save_failed",
        ));
    }

    let out = build_settings_payload(&admin.state).await;
    Ok(Json(out))
}

// ---------------------------------------------------------------------------
// Banner
// ---------------------------------------------------------------------------

pub(super) async fn get_banner(
    admin: AdminReadDb<section::Banner>,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let sel = db.q(sql!("SELECT * FROM {banner} WHERE id = 1 LIMIT 1"));
    let row = sqlx::query(&sel).fetch_optional(db.pool()).await?;

    let payload = if let Some(r) = row {
        json!({
            "titleEn": r.try_get::<Option<String>, _>("title_en").ok().flatten().unwrap_or_default(),
            "titleFr": r.try_get::<Option<String>, _>("title_fr").ok().flatten().unwrap_or_default(),
            "subtitleEn": r.try_get::<Option<String>, _>("subtitle_en").ok().flatten().unwrap_or_default(),
            "subtitleFr": r.try_get::<Option<String>, _>("subtitle_fr").ok().flatten().unwrap_or_default(),
            "btnLabelEn": r.try_get::<Option<String>, _>("btn_label_en").ok().flatten().unwrap_or_default(),
            "btnLabelFr": r.try_get::<Option<String>, _>("btn_label_fr").ok().flatten().unwrap_or_default(),
            "btnUrl": r.try_get::<Option<String>, _>("btn_url").ok().flatten().unwrap_or_default(),
            "bgImage": r.try_get::<Option<String>, _>("bg_image").ok().flatten(),
        })
    } else {
        json!({
            "titleEn": "",
            "titleFr": "",
            "subtitleEn": "",
            "subtitleFr": "",
            "btnLabelEn": "",
            "btnLabelFr": "",
            "btnUrl": "",
            "bgImage": Value::Null,
        })
    };
    Ok(Json(payload))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BannerWritePayload {
    #[serde(default)]
    title_en: String,
    #[serde(default)]
    title_fr: String,
    #[serde(default)]
    subtitle_en: String,
    #[serde(default)]
    subtitle_fr: String,
    #[serde(default)]
    btn_label_en: String,
    #[serde(default)]
    btn_label_fr: String,
    #[serde(default)]
    btn_url: String,
    #[serde(default)]
    bg_image: Option<String>,
}

struct BannerValidationInput<'a> {
    title_en: &'a str,
    title_fr: &'a str,
    subtitle_en: &'a str,
    subtitle_fr: &'a str,
    btn_label_en: &'a str,
    btn_label_fr: &'a str,
    btn_url: &'a str,
    bg_image: Option<&'a str>,
}

fn validate_banner_fields(input: &BannerValidationInput<'_>, errors: &mut Vec<String>) {
    if input.title_en.chars().count() > BANNER_TITLE_MAX_CHARS {
        errors.push(format!(
            "English title: {BANNER_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.title_fr.chars().count() > BANNER_TITLE_MAX_CHARS {
        errors.push(format!(
            "French title: {BANNER_TITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.subtitle_en.chars().count() > BANNER_SUBTITLE_MAX_CHARS {
        errors.push(format!(
            "English subtitle: {BANNER_SUBTITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.subtitle_fr.chars().count() > BANNER_SUBTITLE_MAX_CHARS {
        errors.push(format!(
            "French subtitle: {BANNER_SUBTITLE_MAX_CHARS} characters at most."
        ));
    }
    if input.btn_label_en.chars().count() > BANNER_BTN_LABEL_MAX_CHARS {
        errors.push(format!(
            "English button label: {BANNER_BTN_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if input.btn_label_fr.chars().count() > BANNER_BTN_LABEL_MAX_CHARS {
        errors.push(format!(
            "French button label: {BANNER_BTN_LABEL_MAX_CHARS} characters at most."
        ));
    }
    if !input.btn_url.is_empty() {
        if !is_safe_url(input.btn_url, true, true, false) {
            errors.push(
                "Button URL must be an http(s) URL or a safe relative path starting with \"/\"."
                    .to_string(),
            );
        } else if input.btn_url.chars().count() > BANNER_URL_MAX_CHARS {
            errors.push(format!(
                "Button URL: {BANNER_URL_MAX_CHARS} characters at most."
            ));
        }
    }
    if input
        .bg_image
        .is_some_and(|bg| bg.chars().count() > BANNER_URL_MAX_CHARS)
    {
        errors.push(format!(
            "Background image path: {BANNER_URL_MAX_CHARS} characters at most."
        ));
    }
}

pub(super) async fn save_banner(
    admin: AdminWriteDb<section::Banner, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let db = admin.db();
    let payload: BannerWritePayload = parse_admin_json(&body)?;

    let sel = db.q(sql!("SELECT bg_image FROM {banner} WHERE id = 1 LIMIT 1"));
    let old_bg = sqlx::query(&sel)
        .fetch_optional(db.pool())
        .await
        .ok()
        .flatten()
        .and_then(|r| r.try_get::<Option<String>, _>("bg_image").ok().flatten());

    let mut errors = Vec::new();
    let raw_bg = payload.bg_image.as_deref().unwrap_or("").trim();
    let bg_image = if !raw_bg.is_empty() {
        match validate_upload_path(
            raw_bg,
            &admin.state.config.uploads_dir,
            &["banner"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            true,
        ) {
            Some(v) => Some(v),
            None => {
                errors.push("Invalid background image path.".to_string());
                None
            }
        }
    } else if old_bg.as_deref().is_some_and(|s| !s.is_empty()) && !admin.ctx.admin.can_delete("banner")
    {
        old_bg
    } else {
        None
    };

    let title_en = payload.title_en.trim().to_string();
    let title_fr = payload.title_fr.trim().to_string();
    let subtitle_en = payload.subtitle_en.trim().to_string();
    let subtitle_fr = payload.subtitle_fr.trim().to_string();
    let btn_label_en = payload.btn_label_en.trim().to_string();
    let btn_label_fr = payload.btn_label_fr.trim().to_string();
    let btn_url = payload.btn_url.trim().to_string();

    validate_banner_fields(
        &BannerValidationInput {
            title_en: &title_en,
            title_fr: &title_fr,
            subtitle_en: &subtitle_en,
            subtitle_fr: &subtitle_fr,
            btn_label_en: &btn_label_en,
            btn_label_fr: &btn_label_fr,
            btn_url: &btn_url,
            bg_image: bg_image.as_deref(),
        },
        &mut errors,
    );
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let ensure = db.q(sql!("INSERT IGNORE INTO {banner} (id) VALUES (1)"));
    sqlx::query(&ensure).execute(db.pool()).await?;

    let upd = db.q(sql!(
        "UPDATE {banner} SET title_en = ?, title_fr = ?, subtitle_en = ?, subtitle_fr = ?, \
         btn_label_en = ?, btn_label_fr = ?, btn_url = ?, bg_image = ? WHERE id = 1"
    ));
    sqlx::query(&upd)
        .bind(&title_en)
        .bind(&title_fr)
        .bind(&subtitle_en)
        .bind(&subtitle_fr)
        .bind(&btn_label_en)
        .bind(&btn_label_fr)
        .bind(&btn_url)
        .bind(&bg_image)
        .execute(db.pool())
        .await?;

    Ok(Json(json!({
        "titleEn": title_en,
        "titleFr": title_fr,
        "subtitleEn": subtitle_en,
        "subtitleFr": subtitle_fr,
        "btnLabelEn": btn_label_en,
        "btnLabelFr": btn_label_fr,
        "btnUrl": btn_url,
        "bgImage": bg_image,
    })))
}

// ---------------------------------------------------------------------------
// Logo
// ---------------------------------------------------------------------------

async fn logo_payload(state: &HostState) -> Value {
    let raw = state.settings.get("logo_path", "").await;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        json!({ "logoPath": Value::Null, "logoUrl": Value::Null })
    } else {
        json!({
            "logoPath": trimmed,
            "logoUrl": asset_url(&state.config.base_url, trimmed),
        })
    }
}

pub(super) async fn get_logo(admin: AdminRead<section::Logo>) -> Result<Json<Value>, AppError> {
    let payload = logo_payload(&admin.state).await;
    Ok(Json(payload))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LogoWritePayload {
    #[serde(default)]
    logo_path: String,
}

pub(super) async fn save_logo(
    admin: AdminWrite<section::Logo, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: LogoWritePayload = parse_admin_json(&body)?;

    let raw = payload.logo_path.trim();
    let Some(validated) = validate_upload_path(
        raw,
        &admin.state.config.uploads_dir,
        &["logo"],
        ADMIN_UPLOAD_IMAGE_EXTS,
        true,
    ) else {
        return Err(admin_validation_error(vec![
            "Invalid logo image path.".to_string(),
        ]));
    };

    if let Err(err) = admin.state.settings.set("logo_path", Some(&validated)).await {
        tracing::warn!(error = %err, "save logo_path failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save logo.",
            "save_failed",
        ));
    }
    let out = logo_payload(&admin.state).await;
    Ok(Json(out))
}

pub(super) async fn delete_logo(
    admin: AdminWrite<section::Logo, cap::Delete>,
) -> Result<Json<Value>, AppError> {
    let current = admin.state.settings.get("logo_path", "").await;
    if !current.trim().is_empty() {
        safe_unlink_upload(
            current.trim(),
            &admin.state.config.uploads_dir,
            &["logo"],
            ADMIN_UPLOAD_IMAGE_EXTS,
        );
    }
    if let Err(err) = admin.state.settings.set("logo_path", None).await {
        tracing::warn!(error = %err, "delete logo_path setting failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not update logo setting.",
            "save_failed",
        ));
    }
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

pub(super) async fn get_privacy(
    admin: AdminRead<section::Privacy>,
) -> Result<Json<Value>, AppError> {
    let content_en = admin.state.settings.get("privacy_content_en", "").await;
    let content_fr = admin.state.settings.get("privacy_content_fr", "").await;
    Ok(Json(json!({ "contentEn": content_en, "contentFr": content_fr })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrivacyPayload {
    #[serde(default)]
    content_en: String,
    #[serde(default)]
    content_fr: String,
}

pub(super) async fn save_privacy(
    admin: AdminWrite<section::Privacy, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: PrivacyPayload = parse_admin_json(&body)?;

    let safe_en = sanitize_html_content(payload.content_en.trim());
    let safe_fr = sanitize_html_content(payload.content_fr.trim());
    let mut errors = Vec::new();
    if safe_en.len() > SITE_SETTING_TEXT_MAX_BYTES {
        errors.push(format!(
            "English privacy policy exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if safe_fr.len() > SITE_SETTING_TEXT_MAX_BYTES {
        errors.push(format!(
            "French privacy policy exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
        ));
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }
    if let Err(err) = admin
        .state
        .settings
        .set_many(&[
            ("privacy_content_en", Some(&safe_en)),
            ("privacy_content_fr", Some(&safe_fr)),
        ])
        .await
    {
        tracing::warn!(error = %err, "save privacy settings failed");
        return Err(admin_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save privacy policy.",
            "save_failed",
        ));
    }
    Ok(Json(json!({ "contentEn": safe_en, "contentFr": safe_fr })))
}

// ---------------------------------------------------------------------------
// Maintenance
// ---------------------------------------------------------------------------

async fn maintenance_payload(state: &HostState) -> Value {
    let settings = state.settings.all().await;
    json!({
        "enabled": settings.get("maintenance_enabled").map(String::as_str) == Some("1"),
        "titleEn": settings.get("maintenance_title_en").cloned().unwrap_or_default(),
        "titleFr": settings.get("maintenance_title_fr").cloned().unwrap_or_default(),
        "textEn": settings.get("maintenance_text_en").cloned().unwrap_or_default(),
        "textFr": settings.get("maintenance_text_fr").cloned().unwrap_or_default(),
    })
}

pub(super) async fn get_maintenance(
    admin: AdminRead<section::Maintenance>,
) -> Result<Json<Value>, AppError> {
    let out = maintenance_payload(&admin.state).await;
    Ok(Json(out))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MaintenanceWritePayload {
    #[serde(default)]
    enabled: bool,
    #[serde(default)]
    title_en: String,
    #[serde(default)]
    title_fr: String,
    #[serde(default)]
    text_en: String,
    #[serde(default)]
    text_fr: String,
}

pub(super) async fn save_maintenance(
    admin: AdminWrite<section::Maintenance, cap::Edit>,
    body: Bytes,
) -> Result<Json<Value>, AppError> {
    let payload: MaintenanceWritePayload = parse_admin_json(&body)?;

    let mut errors = Vec::new();
    for (label, val) in [
        ("English title", payload.title_en.trim()),
        ("French title", payload.title_fr.trim()),
        ("English text", payload.text_en.trim()),
        ("French text", payload.text_fr.trim()),
    ] {
        if val.len() > SITE_SETTING_TEXT_MAX_BYTES {
            errors.push(format!(
                "{label} exceeds the maximum size ({SITE_SETTING_TEXT_MAX_BYTES} bytes)."
            ));
        }
    }
    if !errors.is_empty() {
        return Err(admin_validation_error(errors));
    }

    let enabled_str = if payload.enabled { "1" } else { "0" };
    let _ = admin
        .state
        .settings
        .set("maintenance_enabled", Some(enabled_str))
        .await;
    let _ = admin
        .state
        .settings
        .set("maintenance_title_en", Some(payload.title_en.trim()))
        .await;
    let _ = admin
        .state
        .settings
        .set("maintenance_title_fr", Some(payload.title_fr.trim()))
        .await;
    let _ = admin
        .state
        .settings
        .set("maintenance_text_en", Some(payload.text_en.trim()))
        .await;
    let _ = admin
        .state
        .settings
        .set("maintenance_text_fr", Some(payload.text_fr.trim()))
        .await;

    let out = maintenance_payload(&admin.state).await;
    Ok(Json(out))
}

#[cfg(test)]
mod tests {
    use super::{
        BANNER_BTN_LABEL_MAX_CHARS, BANNER_SUBTITLE_MAX_CHARS, BANNER_TITLE_MAX_CHARS,
        BANNER_URL_MAX_CHARS, BannerValidationInput, OG_IMAGE_MAX_CHARS, SITE_NAME_MAX_CHARS,
        SITE_SETTING_TEXT_MAX_BYTES, SiteSettingsWritePayload, TWITTER_HANDLE_MAX_CHARS,
        validate_banner_fields, validate_site_settings,
    };

    fn empty_settings() -> SiteSettingsWritePayload {
        SiteSettingsWritePayload {
            site_name: String::new(),
            cookie_consent_en: String::new(),
            cookie_consent_fr: String::new(),
            meta_description_en: String::new(),
            meta_description_fr: String::new(),
            og_image: String::new(),
            twitter_handle: String::new(),
        }
    }

    #[test]
    fn validate_site_settings_rejects_protocol_relative_og_image_and_overlong_fields() {
        for bad_og in [
            "//evil.com/x.png",
            "///evil.com/x.png",
            "javascript:alert(1)",
            "../etc/passwd",
        ] {
            let mut p = empty_settings();
            p.og_image = bad_og.to_string();
            let mut errs = Vec::new();
            validate_site_settings(&p, &mut errs);
            assert_eq!(errs.len(), 1, "expected 1 error for {bad_og:?}, got {errs:?}");
        }

        for ok_og in [
            "",
            "uploads/logo/site.png",
            "/assets/og.png",
            "https://cdn.altered.re/og.png",
        ] {
            let mut p = empty_settings();
            p.og_image = ok_og.to_string();
            let mut errs = Vec::new();
            validate_site_settings(&p, &mut errs);
            assert!(errs.is_empty(), "expected no errors for {ok_og:?}, got {errs:?}");
        }

        let overlong = SiteSettingsWritePayload {
            site_name: "S".repeat(SITE_NAME_MAX_CHARS + 1),
            cookie_consent_en: "x".repeat(SITE_SETTING_TEXT_MAX_BYTES + 1),
            cookie_consent_fr: "x".repeat(SITE_SETTING_TEXT_MAX_BYTES + 1),
            meta_description_en: "x".repeat(SITE_SETTING_TEXT_MAX_BYTES + 1),
            meta_description_fr: "x".repeat(SITE_SETTING_TEXT_MAX_BYTES + 1),
            og_image: format!("uploads/{}", "a".repeat(OG_IMAGE_MAX_CHARS)),
            twitter_handle: "@".repeat(TWITTER_HANDLE_MAX_CHARS + 1),
        };
        let mut errs = Vec::new();
        validate_site_settings(&overlong, &mut errs);
        assert_eq!(errs.len(), 7, "expected 7 length errors, got {errs:?}");
    }

    #[test]
    fn validate_banner_fields_enforces_column_limits() {
        let ok_title = "T".repeat(BANNER_TITLE_MAX_CHARS);
        let ok_sub = "S".repeat(BANNER_SUBTITLE_MAX_CHARS);
        let ok_btn = "B".repeat(BANNER_BTN_LABEL_MAX_CHARS);
        let ok_url = format!("https://altered.re/{}", "a".repeat(BANNER_URL_MAX_CHARS - 19));
        let mut ok_errors = Vec::new();
        validate_banner_fields(
            &BannerValidationInput {
                title_en: &ok_title,
                title_fr: &ok_title,
                subtitle_en: &ok_sub,
                subtitle_fr: &ok_sub,
                btn_label_en: &ok_btn,
                btn_label_fr: &ok_btn,
                btn_url: &ok_url,
                bg_image: Some("uploads/banner/bg.webp"),
            },
            &mut ok_errors,
        );
        assert!(ok_errors.is_empty(), "expected no errors, got {ok_errors:?}");

        let long_title = "T".repeat(BANNER_TITLE_MAX_CHARS + 1);
        let long_sub = "S".repeat(BANNER_SUBTITLE_MAX_CHARS + 1);
        let long_btn = "B".repeat(BANNER_BTN_LABEL_MAX_CHARS + 1);
        let long_url = format!("https://altered.re/{}", "a".repeat(BANNER_URL_MAX_CHARS));
        let long_bg = format!("uploads/banner/{}", "b".repeat(BANNER_URL_MAX_CHARS));
        let mut errors = Vec::new();
        validate_banner_fields(
            &BannerValidationInput {
                title_en: &long_title,
                title_fr: &long_title,
                subtitle_en: &long_sub,
                subtitle_fr: &long_sub,
                btn_label_en: &long_btn,
                btn_label_fr: &long_btn,
                btn_url: &long_url,
                bg_image: Some(&long_bg),
            },
            &mut errors,
        );
        assert_eq!(errors.len(), 8, "expected 8 length errors, got {errors:?}");
    }
}
