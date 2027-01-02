mod access;
mod chrome;
mod cms;
mod community;
mod dashboard;
mod feature_admin;
mod guards;
mod media_import;
mod news;
mod upload;

use std::sync::Arc;

use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::auth::extractors::SessionContext;
use crate::auth::rbac::{CORE_ADMIN_SECTIONS, is_card_section, load_group_by_id};
use crate::error::{ApiError, AppError};
use crate::policy::maintenance::is_maintenance_enabled;
use crate::repositories::groups::fetch_preview_groups;
use crate::state::HostState;

pub use crate::api::site::asset_url;
pub use content_html::validate_svg_upload;
pub use guards::{
    AdminPanel, AdminPanelCsrf, AdminRead, AdminReadDb, AdminSection, AdminSessionSlot, AdminWrite,
    AdminWriteDb, ManagedSession, WriteCap, admin_error, admin_session_middleware,
    admin_validation_error, cap, clamp_sort_order, db_err, escape_like_pattern,
    group_exceeds_caller, is_safe_http_url,
    is_safe_url, is_true_super_admin, multipart_error_to_admin, parse_admin_json,
    require_any_section_create_or_edit, require_any_section_read, require_admin_csrf,
    require_admin_panel, require_db, require_section_read, require_section_write,
    require_true_super_admin, row_bool, row_datetime_opt, row_i64, row_opt_i64, section, slugify,
    swap_sort_order,
};
pub use media_import::import_external_images;
pub use upload::{
    is_safe_filename, is_valid_media_folder_name, random_upload_basename, safe_unlink_upload,
    save_raster_as_webp, validate_and_save_raster_webp, validate_raster_image,
    validate_upload_path, write_file_atomic,
};

/// Default raster upload size cap (5 MiB, matching PHP `UPLOAD_MAX_SIZE`).
pub const UPLOAD_MAX_SIZE: usize = 5 * 1024 * 1024;
/// Multipart request body limit for admin upload routes (10 MiB = 5 MiB file + framing/fields).
pub const ADMIN_MULTIPART_MAX_BODY: usize = 10 * 1024 * 1024;
/// Default SVG upload size cap (2 MiB, matching PHP `UPLOAD_MAX_SIZE_SVG`).
pub const UPLOAD_MAX_SIZE_SVG: usize = 2 * 1024 * 1024;
/// Maximum raster width after WebP resize (matching PHP `imageConvertToWebp`).
pub const UPLOAD_MAX_WEBP_WIDTH: u32 = 1400;
/// Allowed extensions for admin image picker paths.
pub const ADMIN_UPLOAD_IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "svg"];
/// Allowed extensions for raster-only uploads (e.g. TinyMCE editor upload).
pub const ADMIN_UPLOAD_RASTER_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif"];
/// Sections whose editors can browse/upload via the shared Media Picker.
pub const MEDIA_CAPABLE_SECTIONS: &[&str] = &[
    "media",
    "news",
    "pages",
    "homepage",
    "banner",
    "logo",
    "footer",
    "privacy",
    "projects",
    "community-builders",
];
/// Sections using TinyMCE rich-text editors (may read `/api/v1/admin/shortcodes` and upload editor images).
pub const TINYMCE_SECTIONS: &[&str] = &["news", "pages", "homepage", "footer", "privacy"];

/// Admin API router aligned with `alteredcore-website/docs/admin-api-contract.md`
/// and `frontend/src/app/features/admin/core/admin-api.service.ts`.
pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        .route("/api/v1/admin/session", get(handle_admin_session))
        .route("/api/v1/admin/session/preview", post(handle_admin_preview))
        .merge(dashboard::router())
        .merge(news::router())
        .merge(cms::router())
        .merge(community::router())
        .merge(chrome::router())
        .merge(access::router())
        .merge(feature_admin::router())
        .layer(axum::middleware::from_fn(admin_session_middleware))
}

// ---------------------------------------------------------------------------
// Section 2: Admin Session & Group Preview
// ---------------------------------------------------------------------------

/// `GET /api/v1/admin/session` — exact schema from `docs/admin-api-contract.md` Section 2.
async fn handle_admin_session(admin: AdminPanel) -> Result<Json<Value>, AppError> {
    let payload = build_admin_session_payload(&admin.state, &admin.ctx).await;
    Ok(Json(payload))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewRequest {
    group_id: Option<i64>,
}

/// `POST /api/v1/admin/session/preview` — activate or clear group preview with clamping.
async fn handle_admin_preview(
    mut admin: AdminPanelCsrf,
    body: axum::body::Bytes,
) -> Result<Json<Value>, AppError> {
    if !admin.ctx.admin.can_preview_groups() {
        return Err(AppError::admin_forbidden(
            "Group preview not permitted.",
            "forbidden",
        ));
    }

    let parsed: PreviewRequest = parse_admin_json(&body)?;

    let target_gid = parsed.group_id.unwrap_or(0);
    if target_gid > 0 {
        let Some(ref db) = admin.state.db else {
            return Err(AppError::admin_not_found("Group not found."));
        };
        let Some(pg) = load_group_by_id(db, target_gid).await else {
            return Err(AppError::admin_not_found("Group not found."));
        };
        admin.ctx.data.sa_preview_group_id = Some(target_gid);
        admin.ctx.dirty = true;
        admin.ctx.admin = admin.ctx.admin.with_preview(Some(pg));
    } else {
        admin.ctx.data.sa_preview_group_id = None;
        admin.ctx.dirty = true;
        admin.ctx.admin = admin.ctx.admin.with_preview(None);
    }

    let payload = build_admin_session_payload(&admin.state, &admin.ctx).await;
    Ok(Json(payload))
}

async fn build_admin_session_payload(state: &HostState, ctx: &SessionContext) -> Value {
    let settings = state.settings.all().await;
    let true_sa = is_true_super_admin(ctx);

    let mut all_sections: Vec<String> = CORE_ADMIN_SECTIONS
        .iter()
        .map(|(k, _)| (*k).to_string())
        .collect();
    for feat_sec in state.features().all_feature_admin_section_keys() {
        if !is_card_section(&feat_sec) && !all_sections.contains(&feat_sec) {
            all_sections.push(feat_sec);
        }
    }

    let mut effective_json = if true_sa {
        json!({
            "canAccessAdmin": true,
            "canCreate": true,
            "canEdit": true,
            "canPublish": true,
            "canDelete": true,
            "canReadonlyAll": false,
            "canPreview": true,
            "sections": all_sections,
        })
    } else if let Some(ref g) = ctx.admin.effective_group {
        json!({
            "canAccessAdmin": g.can_access_admin,
            "canCreate": g.can_create,
            "canEdit": g.can_edit,
            "canPublish": g.can_publish,
            "canDelete": g.can_delete,
            "canReadonlyAll": g.can_readonly_all,
            "canPreview": g.can_preview,
            "sections": g.sections,
        })
    } else {
        json!({
            "canAccessAdmin": false,
            "canCreate": false,
            "canEdit": false,
            "canPublish": false,
            "canDelete": false,
            "canReadonlyAll": false,
            "canPreview": false,
            "sections": [],
        })
    };
    // The card pages follow the caller's Keycloak roles, whatever their site group lists.
    if let Some(sections) = effective_json["sections"].as_array_mut() {
        sections.retain(|s| !s.as_str().is_some_and(is_card_section));
        sections.extend(ctx.admin.card_sections().iter().map(|s| json!(s)));
    }
    if !ctx.admin.card_sections().is_empty() {
        effective_json["canAccessAdmin"] = json!(true);
    }

    let real_group_json = ctx.admin.real_group.as_ref().map(|g| {
        json!({
            "id": g.id,
            "name": g.name,
            "slug": g.slug,
            "color": g.color,
            "icon": g.icon,
        })
    });

    let preview_enabled = ctx.admin.can_preview_groups();
    let preview_groups: Vec<Value> = if preview_enabled
        && let Some(ref db) = state.db
    {
        fetch_preview_groups(db).await
    } else {
        Vec::new()
    };

    let (active_gid, active_gname) = if ctx.admin.is_previewing {
        (
            ctx.data.sa_preview_group_id,
            ctx.admin.effective_group.as_ref().map(|g| g.name.clone()),
        )
    } else {
        (None, None)
    };

    let policy = state.features().evaluate(
        &settings,
        ctx.admin.can_view_admin_panel_effective(),
        &state.config.base_url,
        &ctx.meta.host,
    );
    let active_features: Vec<String> = state
        .features()
        .definitions()
        .keys()
        .filter(|id| policy.is_feature_active(id))
        .cloned()
        .collect();

    let mut feature_admin_sections = Vec::new();
    for (id, feat) in state.features().definitions() {
        let is_active = policy.is_feature_active(id);
        for sec in &feat.admin {
            feature_admin_sections.push(json!({
                "section": sec.section,
                "featureId": id,
                "featureName": feat.name,
                "featureActive": is_active,
                "labelEn": sec.label_en,
                "labelFr": sec.label_fr,
                "icon": sec.icon,
                "hideInNav": sec.hide_in_nav,
            }));
        }
    }

    let user_json = if let Some(ref u) = ctx.resolved_user {
        json!({
            "id": u.id,
            "username": u.username,
            "email": u.email,
            "isSuperAdmin": ctx.admin.is_super_admin,
        })
    } else {
        json!({
            "id": ctx.data.user_id.unwrap_or(0),
            "username": ctx.data.admin_username.as_deref().unwrap_or("admin"),
            "email": Value::Null,
            "isSuperAdmin": ctx.admin.is_super_admin,
        })
    };

    let listmonk_enabled = state.listmonk.is_some();
    let listmonk_url = if listmonk_enabled {
        state
            .config
            .services
            .listmonk_url
            .trim()
            .trim_end_matches('/')
            .to_string()
    } else {
        String::new()
    };

    json!({
        "user": user_json,
        "isTrueSuperAdmin": true_sa,
        "realGroup": real_group_json,
        "effective": effective_json,
        "preview": {
            "enabled": preview_enabled,
            "activeGroupId": active_gid,
            "activeGroupName": active_gname,
            "groups": preview_groups,
        },
        "flags": {
            "maintenanceEnabled": is_maintenance_enabled(&settings),
            "translateEnabled": state.translate.is_some(),
            "listmonkEnabled": listmonk_enabled,
            "listmonkUrl": listmonk_url,
            "cardApiDrivesFrontier": !state.config.services.cardapi_url.trim().is_empty(),
            "storeKcUserData": state.config.keycloak.store_user_data,
        },
        "activeFeatures": active_features,
        "featureAdminSections": feature_admin_sections,
    })
}

/// Standard `{ direction: "up" | "down" }` body for sort-order reorder endpoints.
#[derive(Debug, Deserialize)]
pub struct MoveDirectionRequest {
    pub direction: String,
}

impl MoveDirectionRequest {
    pub fn is_up(&self) -> Result<bool, ApiError> {
        match self.direction.trim().to_ascii_lowercase().as_str() {
            "up" => Ok(true),
            "down" => Ok(false),
            _ => Err(admin_validation_error(vec![
                "Direction must be \"up\" or \"down\".".to_string(),
            ])),
        }
    }
}
