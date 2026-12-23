use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use chrono::Utc;
use integrations::github::{
    FeedbackServiceMeta, FeedbackSubmission, default_feedback_types, validate_feedback_input,
};
use integrations::listmonk::{
    SubscribeOutcome, SubscribeRequest, is_valid_email, normalize_public_subscribe_outcome,
};
use serde_json::{Value, json};
use sqlx::Row;
use tracing::warn;

use crate::api::site::{
    asset_url, cooldown_remaining, is_http_url, json_ok_with_session, mark_cooldown,
    mask_email, mask_project_submitted_by, parse_mysql_datetime, read_input_object, site_str,
    site_truthy,
};
use crate::auth::extractors::{SessionContext, negotiate_accept_language};
use crate::auth::session::unix_now;
use crate::state::HostState;

const FEEDBACK_RATE_LIMIT_SECS: i64 = 600;
const PROJECTS_COOLDOWN_SECS: i64 = 60;
const NEWSLETTER_COOLDOWN_SECS: i64 = 15;

/// `GET` & `POST /api/v1/site/projects` — exact port of `api/v1/site/projects.php`.
pub async fn handle_projects(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    method: &Method,
    headers: &HeaderMap,
    query: &HashMap<String, String>,
    body: &[u8],
) -> Response {
    let ui_lang = ctx.ui_lang();
    if *method == Method::POST {
        let input = match read_input_object(headers, body) {
            Ok(m) => m,
            Err(err) => {
                let mut resp = err.into_response();
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        };
        if site_truthy(input.get("_hp")) {
            return json_ok_with_session(state, ctx, StatusCode::OK, json!({ "ok": true })).await;
        }
        let now = unix_now();
        let cooldown = cooldown_remaining(&ctx.data, "projects", PROJECTS_COOLDOWN_SECS, now);
        if cooldown > 0 {
            let mut resp = json_ok_with_session(
                state,
                ctx,
                StatusCode::TOO_MANY_REQUESTS,
                json!({
                    "ok": false,
                    "error": if ui_lang == "fr" {
                        "Veuillez patienter avant de soumettre un autre projet."
                    } else {
                        "Please wait before submitting another project."
                    },
                    "waitSecondsLeft": cooldown,
                }),
            )
            .await;
            if let Ok(v) = HeaderValue::from_str(&cooldown.to_string()) {
                resp.headers_mut().insert(header::RETRY_AFTER, v);
            }
            return resp;
        }

        let p_title = site_str(input.get("title").or_else(|| input.get("p_title")), "")
            .trim()
            .to_string();
        let p_url = site_str(input.get("url").or_else(|| input.get("p_url")), "")
            .trim()
            .to_string();
        let p_desc = site_str(input.get("description").or_else(|| input.get("p_desc")), "")
            .trim()
            .to_string();
        let p_contact = site_str(input.get("contact").or_else(|| input.get("p_contact")), "")
            .trim()
            .to_string();
        let p_screenshot = site_str(
            input.get("screenshot").or_else(|| input.get("p_screenshot")),
            "",
        )
        .trim()
        .to_string();

        let mut errors: Vec<&str> = Vec::new();
        if p_title.is_empty() || p_title.chars().count() > 200 {
            errors.push(if ui_lang == "fr" {
                "Le nom du projet est requis (200 caractères max)."
            } else {
                "Project name is required (max 200 characters)."
            });
        }
        if p_desc.chars().count() > 4000 {
            errors.push(if ui_lang == "fr" {
                "La description ne doit pas dépasser 4000 caractères."
            } else {
                "Description must not exceed 4000 characters."
            });
        }
        if p_url.chars().count() > 500 || !is_http_url(&p_url) {
            errors.push(if ui_lang == "fr" {
                "Une URL http(s) valide est requise (500 caractères max)."
            } else {
                "A valid http(s) URL is required (max 500 characters)."
            });
        }
        if p_contact.is_empty() || p_contact.chars().count() > 200 {
            errors.push(if ui_lang == "fr" {
                "Veuillez indiquer un moyen de vous contacter (200 caractères max)."
            } else {
                "Please tell us how to reach you (max 200 characters)."
            });
        }
        if !p_screenshot.is_empty()
            && (p_screenshot.chars().count() > 500 || !is_http_url(&p_screenshot))
        {
            errors.push(if ui_lang == "fr" {
                "L'URL de la capture d'écran n'est pas valide (500 caractères max)."
            } else {
                "The screenshot URL is not valid (max 500 characters)."
            });
        }

        if !errors.is_empty() {
            return json_ok_with_session(
                state,
                ctx,
                StatusCode::UNPROCESSABLE_ENTITY,
                json!({
                    "ok": false,
                    "error": errors[0],
                    "errors": errors,
                }),
            )
            .await;
        }

        if let Some(ref db) = state.db {
            let sql = db.q(
                "INSERT INTO {projects} (title, description, url, image, submitted_by, source, is_approved, is_visible) \
                 VALUES (?, ?, ?, ?, ?, 'user', 0, 0)",
            );
            let res = sqlx::query(&sql)
                .bind(&p_title)
                .bind((!p_desc.is_empty()).then_some(p_desc.as_str()))
                .bind(&p_url)
                .bind((!p_screenshot.is_empty()).then_some(p_screenshot.as_str()))
                .bind(&p_contact)
                .execute(db.pool())
                .await;
            if let Err(err) = res {
                warn!(error = %err, "failed to insert submitted project");
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::INTERNAL_SERVER_ERROR,
                    json!({ "ok": false, "error": "An error occurred. Please try again." }),
                )
                .await;
            }
        }
        mark_cooldown(&mut ctx.data, "projects", now);
        ctx.dirty = true;
        return json_ok_with_session(state, ctx, StatusCode::CREATED, json!({ "ok": true })).await;
    }

    // GET /api/v1/site/projects
    let col = if ui_lang == "fr" { "fr" } else { "en" };
    let mut categories: Vec<Value> = Vec::new();
    let mut active_cat_id: Option<i64> = None;
    let cat_slug = query.get("cat").map(|s| s.trim()).unwrap_or("");

    if let Some(ref db) = state.db {
        let cat_sql = db.q(&format!(
            "SELECT id, slug, name_{col} AS name FROM {{project_categories}} \
             WHERE is_hidden = 0 ORDER BY sort_order, name_{col}"
        ));
        if let Ok(rows) = sqlx::query(&cat_sql).fetch_all(db.pool()).await {
            for r in rows {
                let id = r.try_get::<i32, _>("id").map(i64::from).unwrap_or(0);
                let slug: String = r.try_get("slug").unwrap_or_default();
                let name: String = r.try_get("name").unwrap_or_default();
                if slug == cat_slug && !cat_slug.is_empty() {
                    active_cat_id = Some(id);
                }
                categories.push(json!({ "id": id, "slug": slug, "name": name }));
            }
        }
    }

    let mut projects: Vec<Value> = Vec::new();
    if let Some(ref db) = state.db {
        let where_cat = if active_cat_id.is_some() {
            " AND p.category_id = ?"
        } else {
            ""
        };
        let proj_sql = db.q(&format!(
            "SELECT p.id, p.title, p.description, p.url, p.image, p.submitted_by, p.source, \
                    c.name_{col} AS category_name, c.slug AS category_slug \
             FROM {{projects}} p \
             LEFT JOIN {{project_categories}} c ON c.id = p.category_id \
             WHERE p.is_approved = 1 AND p.is_visible = 1 AND (c.is_hidden = 0 OR c.id IS NULL){where_cat} \
             ORDER BY p.sort_order ASC, p.created_at ASC"
        ));
        let mut q = sqlx::query(&proj_sql);
        if let Some(cid) = active_cat_id {
            q = q.bind(cid);
        }
        if let Ok(rows) = q.fetch_all(db.pool()).await {
            for r in rows {
                let raw_url: String = r.try_get("url").unwrap_or_default();
                let raw_sub: String = r
                    .try_get::<Option<String>, _>("submitted_by")
                    .ok()
                    .flatten()
                    .unwrap_or_default();
                let raw_src: String = r
                    .try_get::<Option<String>, _>("source")
                    .ok()
                    .flatten()
                    .unwrap_or_default();
                let img = r
                    .try_get::<Option<String>, _>("image")
                    .ok()
                    .flatten()
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| asset_url(&state.config.base_url, &s));
                projects.push(json!({
                    "id": r.try_get::<i32, _>("id").unwrap_or(0),
                    "title": r.try_get::<String, _>("title").unwrap_or_default(),
                    "description": r.try_get::<Option<String>, _>("description").ok().flatten().unwrap_or_default(),
                    "url": if is_http_url(&raw_url) { raw_url } else { String::new() },
                    "imageUrl": img,
                    "submittedBy": mask_project_submitted_by(&raw_sub, &raw_src),
                    "categoryName": r.try_get::<Option<String>, _>("category_name").ok().flatten().unwrap_or_default(),
                    "categorySlug": r.try_get::<Option<String>, _>("category_slug").ok().flatten().unwrap_or_default(),
                }));
            }
        }
    }

    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "categories": categories,
            "activeCat": cat_slug,
            "projects": projects,
        }),
    )
    .await
}

/// `POST /api/v1/site/newsletter` — exact port of `api/v1/site/newsletter.php` (incl. WPC-009).
pub async fn handle_newsletter(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    let nl_lang = ctx.ui_lang();
    if !state.config.show_newsletter {
        return json_ok_with_session(
            state,
            ctx,
            StatusCode::NOT_FOUND,
            json!({
                "ok": false,
                "status": "disabled",
                "error": if nl_lang == "fr" {
                    "La newsletter est désactivée."
                } else {
                    "The newsletter is disabled."
                },
            }),
        )
        .await;
    }

    let double_opt_in = state.config.services.listmonk_double_opt_in;
    let status_msg = |st: &str| -> &'static str {
        match (st, nl_lang == "fr") {
            ("subscribed", true) => "Inscription confirmée, merci !",
            ("subscribed", false) => "Subscription confirmed, thank you!",
            ("pending", true) => {
                "Si cette adresse peut être inscrite, un e-mail de confirmation vient d'être envoyé."
            }
            ("pending", false) => {
                "If this address can be subscribed, a confirmation email has been sent."
            }
            ("already", true) => "Cette adresse est déjà inscrite.",
            _ => "This email is already subscribed.",
        }
    };

    let input = match read_input_object(headers, body) {
        Ok(m) => m,
        Err(err) => {
            let mut resp = err.into_response();
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }
    };
    if site_truthy(input.get("_hp")) {
        let hp_status = if double_opt_in { "pending" } else { "subscribed" };
        return json_ok_with_session(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "ok": true,
                "status": hp_status,
                "message": status_msg(hp_status),
            }),
        )
        .await;
    }

    let now = unix_now();
    let cooldown = cooldown_remaining(&ctx.data, "newsletter", NEWSLETTER_COOLDOWN_SECS, now);
    if cooldown > 0 {
        let mut resp = json_ok_with_session(
            state,
            ctx,
            StatusCode::TOO_MANY_REQUESTS,
            json!({
                "ok": false,
                "status": "rate_limited",
                "error": if nl_lang == "fr" {
                    "Veuillez patienter quelques secondes avant de réessayer."
                } else {
                    "Please wait a few seconds before trying again."
                },
                "waitSecondsLeft": cooldown,
            }),
        )
        .await;
        if let Ok(v) = HeaderValue::from_str(&cooldown.to_string()) {
            resp.headers_mut().insert(header::RETRY_AFTER, v);
        }
        return resp;
    }

    let use_account =
        site_truthy(input.get("useAccount")) || site_truthy(input.get("nl_use_account"));
    let nl_email = if use_account && ctx.is_logged_in() {
        ctx.resolved_user
            .as_ref()
            .and_then(|u| u.email.clone())
            .unwrap_or_default()
    } else {
        site_str(input.get("email").or_else(|| input.get("nl_email")), "")
            .trim()
            .to_string()
    };

    if nl_email.len() > 254 || !is_valid_email(&nl_email) {
        return json_ok_with_session(
            state,
            ctx,
            StatusCode::UNPROCESSABLE_ENTITY,
            json!({
                "ok": false,
                "status": "invalid_email",
                "error": if nl_lang == "fr" {
                    "Veuillez saisir une adresse e-mail valide."
                } else {
                    "Please enter a valid email address."
                },
            }),
        )
        .await;
    }

    if let Some(ref lm) = state.listmonk {
        let is_own_account = ctx.resolved_user.as_ref().is_some_and(|u| {
            use_account
                || u.email
                    .as_deref()
                    .is_some_and(|e| e.eq_ignore_ascii_case(&nl_email))
        });
        mark_cooldown(&mut ctx.data, "newsletter", now);
        ctx.dirty = true;

        let local_part = nl_email.split('@').next().unwrap_or("").to_string();
        let name = if is_own_account {
            ctx.resolved_user
                .as_ref()
                .map(|u| u.username.clone())
                .filter(|s| !s.is_empty())
                .unwrap_or(local_part)
        } else {
            local_part
        };

        let mut attribs = BTreeMap::new();
        attribs.insert("lang".to_string(), Value::String(nl_lang.to_string()));
        attribs.insert("lang_source".to_string(), Value::String("website".into()));
        attribs.insert("source".to_string(), Value::String("website_home".into()));
        if is_own_account
            && let Some(sub) = ctx.resolved_user.as_ref().and_then(|u| u.sub.clone())
            && !sub.is_empty()
        {
            attribs.insert("keycloak_id".to_string(), Value::String(sub));
        }
        attribs.insert(
            "subscribed_at".to_string(),
            Value::String(Utc::now().format("%Y-%m-%d").to_string()),
        );

        let req = SubscribeRequest {
            email: nl_email,
            name,
            lang: nl_lang.to_string(),
            attribs,
            double_opt_in: Some(double_opt_in),
        };

        return match lm.subscribe(&req).await {
            Ok(outcome) => {
                let effective =
                    normalize_public_subscribe_outcome(outcome, double_opt_in, is_own_account);
                match effective {
                    SubscribeOutcome::Subscribed => {
                        json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::OK,
                            json!({
                                "ok": true,
                                "status": "subscribed",
                                "message": status_msg("subscribed"),
                            }),
                        )
                        .await
                    }
                    SubscribeOutcome::Pending => {
                        json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::OK,
                            json!({
                                "ok": true,
                                "status": "pending",
                                "message": status_msg("pending"),
                            }),
                        )
                        .await
                    }
                    SubscribeOutcome::Already => {
                        json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::OK,
                            json!({
                                "ok": true,
                                "status": "already",
                                "message": status_msg("already"),
                            }),
                        )
                        .await
                    }
                    SubscribeOutcome::Blocklisted => {
                        json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::FORBIDDEN,
                            json!({
                                "ok": false,
                                "status": "blocklisted",
                                "error": if nl_lang == "fr" {
                                    "Cette adresse ne peut pas être inscrite. Contactez-nous s'il s'agit d'une erreur."
                                } else {
                                    "This address cannot be subscribed. Contact us if this is a mistake."
                                },
                            }),
                        )
                        .await
                    }
                }
            }
            Err(err) => {
                warn!(error = %err, "Listmonk subscribe failed");
                json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::BAD_GATEWAY,
                    json!({
                        "ok": false,
                        "status": "error",
                        "error": if nl_lang == "fr" {
                            "Le service de newsletter n'a pas répondu. Réessayez plus tard."
                        } else {
                            "The newsletter service did not answer. Please try again later."
                        },
                    }),
                )
                .await
            }
        };
    }

    // Fallback to local `{prefix}newsletter_sub` table when Listmonk is not configured.
    let status = if let Some(ref db) = state.db {
        let sql = db.q("INSERT IGNORE INTO {newsletter_sub} (email) VALUES (?)");
        match sqlx::query(&sql).bind(&nl_email).execute(db.pool()).await {
            Ok(res) if res.rows_affected() > 0 => "subscribed",
            Ok(_) => "already",
            Err(err) => {
                warn!(error = %err, "newsletter_sub insert failed");
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::INTERNAL_SERVER_ERROR,
                    json!({
                        "ok": false,
                        "status": "error",
                        "error": "Database error",
                    }),
                )
                .await;
            }
        }
    } else {
        "subscribed"
    };

    mark_cooldown(&mut ctx.data, "newsletter", now);
    ctx.dirty = true;
    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "ok": true,
            "status": status,
            "message": status_msg(status),
        }),
    )
    .await
}

/// `GET` & `POST /api/v1/site/feedback` — exact port of `api/v1/site/feedback.php`.
pub async fn handle_feedback(
    state: &Arc<HostState>,
    ctx: SessionContext,
    settings: &HashMap<String, String>,
    method: &Method,
    headers: &HeaderMap,
    body: &[u8],
) -> Response {
    let ui_lang = ctx.ui_lang();
    let user = ctx.resolved_user.as_ref();
    let kc_sub = user
        .and_then(|u| u.sub.as_deref())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("user:{}", ctx.user_id()));
    let kc_username = user
        .map(|u| u.username.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(&kc_sub)
        .to_string();

    let type_map = default_feedback_types();
    let mut service_order: Vec<String> = vec!["general".to_string()];
    let mut service_map: HashMap<String, FeedbackServiceMeta> = HashMap::from([(
        "general".to_string(),
        FeedbackServiceMeta {
            gh_label: "general".to_string(),
            body_name: "Général".to_string(),
        },
    )]);

    let is_admin = ctx.admin.can_view_admin_panel_effective();
    let policy = state
        .features()
        .evaluate(settings, is_admin, &state.config.base_url, &ctx.meta.host);
    for (fid, def) in state.features().definitions() {
        if !policy.is_feature_active(fid) {
            continue;
        }
        for (svc_key, svc_meta) in &def.feedback_services {
            if !service_map.contains_key(svc_key) {
                service_order.push(svc_key.clone());
            }
            service_map.insert(
                svc_key.clone(),
                FeedbackServiceMeta {
                    gh_label: svc_meta.gh_label.clone(),
                    body_name: svc_meta.body_name.clone(),
                },
            );
        }
    }
    if !service_map.contains_key("other") {
        service_order.push("other".to_string());
    }
    service_map.insert(
        "other".to_string(),
        FeedbackServiceMeta {
            gh_label: "other".to_string(),
            body_name: "Autres".to_string(),
        },
    );

    let now = unix_now();
    let last_at: i64 = if let Some(ref db) = state.db {
        let sql = db.q("SELECT last_at FROM {feedback_rate_limit} WHERE kc_sub = ? LIMIT 1");
        sqlx::query_scalar::<_, u32>(&sql)
            .bind(&kc_sub)
            .fetch_optional(db.pool())
            .await
            .ok()
            .flatten()
            .map(i64::from)
            .unwrap_or(0)
    } else {
        ctx.data.rate_limits.get("feedback").copied().unwrap_or(0)
    };

    let elapsed = if last_at > 0 { now - last_at } else { i64::MAX };
    let is_rate_limited = elapsed < FEEDBACK_RATE_LIMIT_SECS;
    let wait_seconds_left = if is_rate_limited {
        (FEEDBACK_RATE_LIMIT_SECS - elapsed).max(1)
    } else {
        0
    };

    let rate_limit_error = || {
        if ui_lang == "fr" {
            "Vous avez soumis trop de demandes récemment. Veuillez patienter avant de réessayer."
        } else {
            "You have submitted too many requests recently. Please wait before trying again."
        }
    };

    if *method == Method::POST {
        let mut ctx = ctx;
        let input = match read_input_object(headers, body) {
            Ok(m) => m,
            Err(err) => {
                let mut resp = err.into_response();
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        };
        if site_truthy(input.get("_hp")) {
            return json_ok_with_session(
                state,
                ctx,
                StatusCode::OK,
                json!({ "ok": true, "issueUrl": "" }),
            )
            .await;
        }
        if is_rate_limited {
            return json_ok_with_session(
                state,
                ctx,
                StatusCode::TOO_MANY_REQUESTS,
                json!({
                    "ok": false,
                    "error": rate_limit_error(),
                    "waitSecondsLeft": wait_seconds_left,
                }),
            )
            .await;
        }

        let site_name = settings
            .get("site_name")
            .filter(|s| !s.is_empty())
            .cloned()
            .unwrap_or_else(|| state.config.site_name.clone());

        let submission = FeedbackSubmission {
            feedback_type: site_str(input.get("type"), "").trim().to_string(),
            service: site_str(input.get("service"), "").trim().to_string(),
            title: site_str(input.get("title"), ""),
            description: site_str(input.get("description"), ""),
            link: site_str(input.get("link"), ""),
            username: kc_username,
            site_name,
        };

        let errors = validate_feedback_input(&submission, &type_map, &service_map, ui_lang);
        if !errors.is_empty() {
            return json_ok_with_session(
                state,
                ctx,
                StatusCode::UNPROCESSABLE_ENTITY,
                json!({
                    "ok": false,
                    "error": errors[0],
                    "errors": errors,
                }),
            )
            .await;
        }

        // Atomically reserve the rate-limit slot before calling GitHub (prevents TOCTOU bypass).
        let cutoff = (now - FEEDBACK_RATE_LIMIT_SECS).max(0) as u32;
        let now_u32 = now.max(0) as u32;
        if let Some(ref db) = state.db {
            let ins = db.q("INSERT IGNORE INTO {feedback_rate_limit} (kc_sub, last_at) VALUES (?, ?)");
            let ins_rows = sqlx::query(&ins)
                .bind(&kc_sub)
                .bind(now_u32)
                .execute(db.pool())
                .await
                .map(|r| r.rows_affected())
                .unwrap_or(0);
            let reserved = if ins_rows == 1 {
                true
            } else {
                let upd = db.q(
                    "UPDATE {feedback_rate_limit} SET last_at = ? WHERE kc_sub = ? AND last_at <= ?",
                );
                sqlx::query(&upd)
                    .bind(now_u32)
                    .bind(&kc_sub)
                    .bind(cutoff)
                    .execute(db.pool())
                    .await
                    .map(|r| r.rows_affected() == 1)
                    .unwrap_or(false)
            };
            if !reserved {
                let cur: i64 = sqlx::query_scalar::<_, u32>(&db.q(
                    "SELECT last_at FROM {feedback_rate_limit} WHERE kc_sub = ? LIMIT 1",
                ))
                .bind(&kc_sub)
                .fetch_optional(db.pool())
                .await
                .ok()
                .flatten()
                .map(i64::from)
                .unwrap_or(now);
                let rem = (FEEDBACK_RATE_LIMIT_SECS - (now - cur).max(0)).max(1);
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::TOO_MANY_REQUESTS,
                    json!({
                        "ok": false,
                        "error": rate_limit_error(),
                        "waitSecondsLeft": rem,
                    }),
                )
                .await;
            }
        }

        let Some(ref gh) = state.github else {
            rollback_feedback_rate_limit(state, &kc_sub, last_at).await;
            return json_ok_with_session(
                state,
                ctx,
                StatusCode::BAD_GATEWAY,
                json!({
                    "ok": false,
                    "error": if ui_lang == "fr" {
                        "Une erreur est survenue lors de la soumission. Veuillez réessayer plus tard."
                    } else {
                        "An error occurred while submitting your request. Please try again later."
                    },
                }),
            )
            .await;
        };

        let type_meta = &type_map[submission.feedback_type.as_str()];
        let svc_meta = &service_map[submission.service.as_str()];
        match gh.submit_feedback(&submission, type_meta, svc_meta).await {
            Ok(issue) => {
                if state.db.is_none() {
                    mark_cooldown(&mut ctx.data, "feedback", now);
                    ctx.dirty = true;
                }
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::CREATED,
                    json!({
                        "ok": true,
                        "issueUrl": issue.html_url,
                        "waitSecondsLeft": FEEDBACK_RATE_LIMIT_SECS,
                    }),
                )
                .await;
            }
            Err(err) => {
                warn!(error = %err, "GitHub feedback issue creation failed");
                rollback_feedback_rate_limit(state, &kc_sub, last_at).await;
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::BAD_GATEWAY,
                    json!({
                        "ok": false,
                        "error": if ui_lang == "fr" {
                            "Une erreur est survenue lors de la soumission. Veuillez réessayer plus tard."
                        } else {
                            "An error occurred while submitting your request. Please try again later."
                        },
                    }),
                )
                .await;
            }
        }
    }

    // GET /api/v1/site/feedback
    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "isRateLimited": is_rate_limited,
            "waitSecondsLeft": wait_seconds_left,
            "githubRepo": state.config.services.github_repo,
            "services": service_order,
        }),
    )
    .await
}

async fn rollback_feedback_rate_limit(state: &HostState, kc_sub: &str, prev_last_at: i64) {
    let Some(ref db) = state.db else {
        return;
    };
    if prev_last_at > 0 {
        let upd = db.q("UPDATE {feedback_rate_limit} SET last_at = ? WHERE kc_sub = ?");
        if let Err(err) = sqlx::query(&upd)
            .bind(prev_last_at as u32)
            .bind(kc_sub)
            .execute(db.pool())
            .await
        {
            tracing::warn!(error = %err, "rollback feedback rate limit failed");
        }
    } else {
        let del = db.q("DELETE FROM {feedback_rate_limit} WHERE kc_sub = ?");
        if let Err(err) = sqlx::query(&del).bind(kc_sub).execute(db.pool()).await {
            tracing::warn!(error = %err, "delete feedback rate limit rollback failed");
        }
    }
}

/// `GET` & `POST /api/v1/site/account` — exact port of `api/v1/site/account.php`.
pub async fn handle_account(
    state: &Arc<HostState>,
    mut ctx: SessionContext,
    method: &Method,
    headers: &HeaderMap,
    query: &HashMap<String, String>,
    body: &[u8],
) -> Response {
    let ui_lang = ctx.ui_lang();
    let user_id = ctx.user_id();

    if *method == Method::POST {
        let input = match read_input_object(headers, body) {
            Ok(m) => m,
            Err(err) => {
                let mut resp = err.into_response();
                ctx.commit(state, resp.headers_mut()).await;
                return resp;
            }
        };
        let action = site_str(input.get("action"), "save_preferences");

        if action == "delete_account" {
            if user_id <= 0 {
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::FORBIDDEN,
                    json!({ "ok": false, "deleted": false, "error": "Account cannot be deleted." }),
                )
                .await;
            }
            let kc_sub = ctx
                .resolved_user
                .as_ref()
                .and_then(|u| u.sub.clone())
                .unwrap_or_default();

            if let Some(ref db) = state.db {
                let mut tx = match db.pool().begin().await {
                    Ok(t) => t,
                    Err(err) => {
                        warn!(error = %err, user_id, "account-delete begin tx failed");
                        return json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::INTERNAL_SERVER_ERROR,
                            json!({ "ok": false, "deleted": false, "error": "Account deletion failed." }),
                        )
                        .await;
                    }
                };

                let del_user = db.q(
                    "DELETE FROM {users} WHERE id = ? AND (kc_sub IS NOT NULL OR local_password_hash IS NOT NULL)",
                );
                match sqlx::query(&del_user).bind(user_id).execute(&mut *tx).await {
                    Ok(res) if res.rows_affected() == 0 => {
                        let _ = tx.rollback().await;
                        return json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::FORBIDDEN,
                            json!({
                                "ok": false,
                                "deleted": false,
                                "error": "Admin-only accounts cannot be self-deleted.",
                            }),
                        )
                        .await;
                    }
                    Err(err) => {
                        warn!(error = %err, user_id, "account-delete user delete failed");
                        let _ = tx.rollback().await;
                        return json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::INTERNAL_SERVER_ERROR,
                            json!({ "ok": false, "deleted": false, "error": "Account deletion failed." }),
                        )
                        .await;
                    }
                    Ok(_) => {}
                }

                for tbl in [
                    "plugin_cac_favorites",
                    "plugin_dcv_votes",
                    "rebuilder_deck_alt_arts",
                    "sessions",
                ] {
                    let sql = db.q(&format!("DELETE FROM {{{tbl}}} WHERE user_id = ?"));
                    if let Err(err) = sqlx::query(&sql).bind(user_id).execute(&mut *tx).await {
                        // Tolerate missing optional table (SQLSTATE 42S02).
                        let is_missing_table = err
                            .as_database_error()
                            .and_then(|d| d.code())
                            .is_some_and(|c| c == "42S02" || c == "1146");
                        if !is_missing_table {
                            warn!(error = %err, table = tbl, user_id, "account-delete cleanup failed");
                            let _ = tx.rollback().await;
                            return json_ok_with_session(
                                state,
                                ctx,
                                StatusCode::INTERNAL_SERVER_ERROR,
                                json!({ "ok": false, "deleted": false, "error": "Account deletion failed." }),
                            )
                            .await;
                        }
                    }
                }

                let uid_key = format!("user:{user_id}");
                let rl_res = if !kc_sub.is_empty() {
                    let sql = db.q(
                        "DELETE FROM {feedback_rate_limit} WHERE kc_sub = ? OR kc_sub = ?",
                    );
                    sqlx::query(&sql)
                        .bind(&kc_sub)
                        .bind(&uid_key)
                        .execute(&mut *tx)
                        .await
                } else {
                    let sql = db.q("DELETE FROM {feedback_rate_limit} WHERE kc_sub = ?");
                    sqlx::query(&sql).bind(&uid_key).execute(&mut *tx).await
                };
                if let Err(err) = rl_res {
                    let is_missing_table = err
                        .as_database_error()
                        .and_then(|d| d.code())
                        .is_some_and(|c| c == "42S02" || c == "1146");
                    if !is_missing_table {
                        warn!(error = %err, user_id, "account-delete feedback_rate_limit failed");
                        let _ = tx.rollback().await;
                        return json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::INTERNAL_SERVER_ERROR,
                            json!({ "ok": false, "deleted": false, "error": "Account deletion failed." }),
                        )
                        .await;
                    }
                }

                if let Err(err) = tx.commit().await {
                    warn!(error = %err, user_id, "account-delete commit failed");
                    return json_ok_with_session(
                        state,
                        ctx,
                        StatusCode::INTERNAL_SERVER_ERROR,
                        json!({ "ok": false, "deleted": false, "error": "Account deletion failed." }),
                    )
                    .await;
                }
            }

            ctx.destroy(state).await;
            let mut resp = (StatusCode::OK, axum::Json(json!({ "ok": true, "deleted": true })))
                .into_response();
            resp.headers_mut().insert(
                header::CACHE_CONTROL,
                HeaderValue::from_static("private, no-store"),
            );
            ctx.commit(state, resp.headers_mut()).await;
            return resp;
        }

        if action == "newsletter_subscribe" || action == "newsletter_unsubscribe" {
            let mut account_email = ctx
                .resolved_user
                .as_ref()
                .and_then(|u| u.email.clone())
                .unwrap_or_default();
            let mut user_lang_pref: Option<String> = None;

            if user_id > 0
                && (account_email.is_empty() || action == "newsletter_subscribe")
                && let Some(ref db) = state.db
            {
                let sql = db.q("SELECT email, lang_pref FROM {users} WHERE id = ? LIMIT 1");
                if let Ok(Some(row)) = sqlx::query(&sql)
                    .bind(user_id)
                    .fetch_optional(db.pool())
                    .await
                {
                    if account_email.is_empty() {
                        account_email = row
                            .try_get::<Option<String>, _>("email")
                            .ok()
                            .flatten()
                            .unwrap_or_default();
                    }
                    user_lang_pref = row
                        .try_get::<Option<String>, _>("lang_pref")
                        .ok()
                        .flatten()
                        .filter(|s| !s.is_empty());
                }
            }

            let Some(ref lm) = state.listmonk else {
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::BAD_REQUEST,
                    json!({ "ok": false, "error": "Newsletter unavailable" }),
                )
                .await;
            };
            if !is_valid_email(&account_email) {
                return json_ok_with_session(
                    state,
                    ctx,
                    StatusCode::BAD_REQUEST,
                    json!({ "ok": false, "error": "Newsletter unavailable" }),
                )
                .await;
            }

            if action == "newsletter_subscribe" {
                let nl_lang = if user_lang_pref.as_deref().unwrap_or(ui_lang) == "fr" {
                    "fr"
                } else {
                    "en"
                };
                let mut attribs = BTreeMap::new();
                attribs.insert("lang".to_string(), Value::String(nl_lang.to_string()));
                attribs.insert("lang_source".to_string(), Value::String("website".into()));
                attribs.insert("source".to_string(), Value::String("website_account".into()));
                if let Some(sub) = ctx.resolved_user.as_ref().and_then(|u| u.sub.clone())
                    && !sub.is_empty()
                {
                    attribs.insert("keycloak_id".to_string(), Value::String(sub));
                }
                attribs.insert(
                    "subscribed_at".to_string(),
                    Value::String(Utc::now().format("%Y-%m-%d").to_string()),
                );
                let req = SubscribeRequest {
                    email: account_email,
                    name: ctx
                        .resolved_user
                        .as_ref()
                        .map(|u| u.username.clone())
                        .unwrap_or_default(),
                    lang: nl_lang.to_string(),
                    attribs,
                    double_opt_in: None,
                };
                return match lm.subscribe(&req).await {
                    Ok(outcome) => {
                        let status_str = match outcome {
                            SubscribeOutcome::Subscribed => "subscribed",
                            SubscribeOutcome::Pending => "pending",
                            SubscribeOutcome::Already => "already",
                            SubscribeOutcome::Blocklisted => "blocklisted",
                        };
                        let ok = !matches!(outcome, SubscribeOutcome::Blocklisted);
                        let http_status = if ok {
                            StatusCode::OK
                        } else {
                            StatusCode::FORBIDDEN
                        };
                        json_ok_with_session(
                            state,
                            ctx,
                            http_status,
                            json!({
                                "ok": ok,
                                "subscribed": matches!(outcome, SubscribeOutcome::Subscribed | SubscribeOutcome::Already),
                                "pending": matches!(outcome, SubscribeOutcome::Pending),
                                "status": status_str,
                                "error": if ok { Value::Null } else { Value::String("Newsletter address is blocklisted".into()) },
                            }),
                        )
                        .await
                    }
                    Err(err) => {
                        warn!(error = %err, "account Listmonk subscribe failed");
                        json_ok_with_session(
                            state,
                            ctx,
                            StatusCode::BAD_GATEWAY,
                            json!({
                                "ok": false,
                                "subscribed": false,
                                "pending": false,
                                "status": "error",
                                "error": "Newsletter service error",
                            }),
                        )
                        .await
                    }
                };
            } else {
                let ok = lm.unsubscribe(&account_email).await.unwrap_or(false);
                return json_ok_with_session(
                    state,
                    ctx,
                    if ok {
                        StatusCode::OK
                    } else {
                        StatusCode::BAD_GATEWAY
                    },
                    json!({
                        "ok": ok,
                        "subscribed": !ok,
                        "pending": false,
                        "error": if ok { Value::Null } else { Value::String("Newsletter service error".into()) },
                    }),
                )
                .await;
            }
        }

        if action != "save_preferences" {
            return json_ok_with_session(
                state,
                ctx,
                StatusCode::BAD_REQUEST,
                json!({ "ok": false, "error": "Unknown action." }),
            )
            .await;
        }

        // Save language preference
        let raw_pref = site_str(
            input.get("lang_pref").or_else(|| input.get("langPref")),
            "",
        );
        let lang_pref: Option<String> = match raw_pref.trim() {
            "en" | "fr" | "es" | "it" | "de" => Some(raw_pref.trim().to_string()),
            _ => None,
        };
        if user_id > 0
            && let Some(ref db) = state.db
        {
            let sql = db.q("UPDATE {users} SET lang_pref = ? WHERE id = ?");
            if let Err(err) = sqlx::query(&sql)
                .bind(&lang_pref)
                .bind(user_id)
                .execute(db.pool())
                .await
            {
                tracing::warn!(user_id, error = %err, "update account lang_pref failed");
            }
        }
        let browser_lang =
            negotiate_accept_language(&ctx.meta.accept_language, &state.config.default_lang);
        let new_lang = lang_pref.clone().unwrap_or(browser_lang);
        ctx.data.lang = Some(new_lang.clone());
        ctx.lang = new_lang.clone();
        ctx.dirty = true;
        let new_ui_lang = ctx.ui_lang();

        return json_ok_with_session(
            state,
            ctx,
            StatusCode::OK,
            json!({
                "ok": true,
                "langPref": lang_pref.unwrap_or_default(),
                "lang": new_lang,
                "uiLang": new_ui_lang,
            }),
        )
        .await;
    }

    // GET /api/v1/site/account
    let mut db_username = String::new();
    let mut db_email = String::new();
    let mut lang_pref = String::new();
    let mut db_kc_sub = String::new();
    let mut db_admin_username = String::new();
    let mut created_at = String::new();

    if user_id > 0
        && let Some(ref db) = state.db
    {
        let sql = db.q(
            "SELECT username, email, lang_pref, kc_sub, admin_username, \
                    CAST(created_at AS CHAR) AS created_at \
             FROM {users} WHERE id = ? LIMIT 1",
        );
        if let Ok(Some(row)) = sqlx::query(&sql)
            .bind(user_id)
            .fetch_optional(db.pool())
            .await
        {
            db_username = row
                .try_get::<Option<String>, _>("username")
                .ok()
                .flatten()
                .unwrap_or_default();
            db_email = row
                .try_get::<Option<String>, _>("email")
                .ok()
                .flatten()
                .unwrap_or_default();
            lang_pref = row
                .try_get::<Option<String>, _>("lang_pref")
                .ok()
                .flatten()
                .unwrap_or_default();
            db_kc_sub = row
                .try_get::<Option<String>, _>("kc_sub")
                .ok()
                .flatten()
                .unwrap_or_default();
            db_admin_username = row
                .try_get::<Option<String>, _>("admin_username")
                .ok()
                .flatten()
                .unwrap_or_default();
            created_at = row
                .try_get::<Option<String>, _>("created_at")
                .ok()
                .flatten()
                .unwrap_or_default();
        }
    }

    let kc_email = ctx
        .resolved_user
        .as_ref()
        .and_then(|u| u.email.clone())
        .unwrap_or_default();
    let kc_sub_effective = if !db_kc_sub.is_empty() {
        db_kc_sub
    } else {
        ctx.resolved_user
            .as_ref()
            .and_then(|u| u.sub.clone())
            .unwrap_or_default()
    };
    let raw_email = if !db_email.is_empty() {
        db_email.clone()
    } else {
        kc_email.clone()
    };
    let account_email = if !kc_email.is_empty() {
        kc_email
    } else {
        db_email
    };

    let newsletter_on = state.listmonk.is_some() && is_valid_email(&account_email);
    let newsletter_sub = if newsletter_on {
        if let Some(ref lm) = state.listmonk {
            lm.find_subscriber(&account_email).await.ok().flatten()
        } else {
            None
        }
    } else {
        None
    };

    let account_type = if !kc_sub_effective.is_empty() {
        "keycloak"
    } else if !db_admin_username.is_empty() || ctx.data.admin_logged_in {
        "local_admin"
    } else {
        "local_user"
    };

    let kc_account_url = if !kc_sub_effective.is_empty() && state.config.keycloak.is_enabled() {
        let enc_realm = content_html::raw_url_encode(&state.config.keycloak.realm);
        Some(format!(
            "{}/realms/{enc_realm}/account/",
            state.config.keycloak.url.trim_end_matches('/')
        ))
    } else {
        None
    };

    let member_since = parse_mysql_datetime(&created_at)
        .map(|dt| dt.format("%d/%m/%Y").to_string())
        .unwrap_or_else(|| "—".to_string());

    let username = if !db_username.is_empty() {
        db_username
    } else {
        ctx.resolved_user
            .as_ref()
            .map(|u| u.username.clone())
            .unwrap_or_default()
    };

    let has_kc_sub = !kc_sub_effective.is_empty();
    let show_plus = query.contains_key("plus");

    json_ok_with_session(
        state,
        ctx,
        StatusCode::OK,
        json!({
            "username": username,
            "emailMasked": if raw_email.is_empty() { String::new() } else { mask_email(&raw_email) },
            "emailFull": raw_email,
            "accountType": account_type,
            "hasKcSub": has_kc_sub,
            "kcSub": if show_plus && has_kc_sub { Value::String(kc_sub_effective) } else { Value::Null },
            "kcAccountUrl": kc_account_url,
            "memberSince": member_since,
            "langPref": lang_pref,
            "newsletter": {
                "enabled": newsletter_on,
                "unavailable": newsletter_on && newsletter_sub.is_none(),
                "blocklisted": newsletter_on && newsletter_sub.as_ref().is_some_and(|s| s.status.is_blocklisted()),
                "subscribed": newsletter_on && newsletter_sub.as_ref().is_some_and(|s| s.subscribed),
                "pending": newsletter_on && newsletter_sub.as_ref().is_some_and(|s| s.pending),
                "emailMasked": if account_email.is_empty() { String::new() } else { mask_email(&account_email) },
                "emailFull": account_email,
            },
        }),
    )
    .await
}
