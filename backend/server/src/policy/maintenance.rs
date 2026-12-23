use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MaintenanceContent {
    pub title: String,
    pub text: String,
}

/// True when `maintenance_enabled` is `'1'` in `site_settings`.
pub fn is_maintenance_enabled(settings: &HashMap<String, String>) -> bool {
    settings.get("maintenance_enabled").map(String::as_str) == Some("1")
}

/// Localized maintenance title & message matching `includes/functions.php::maintenanceContent()`.
pub fn maintenance_content(settings: &HashMap<String, String>, ui_lang: &str) -> MaintenanceContent {
    let lang = if ui_lang == "fr" { "fr" } else { "en" };
    let title = settings
        .get(&format!("maintenance_title_{lang}"))
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| {
            if lang == "fr" {
                "Maintenance en cours".to_string()
            } else {
                "Under Maintenance".to_string()
            }
        });
    let text = settings
        .get(&format!("maintenance_text_{lang}"))
        .filter(|s| !s.is_empty())
        .cloned()
        .unwrap_or_else(|| {
            if lang == "fr" {
                "Le site est temporairement indisponible. Merci de revenir bientôt.".to_string()
            } else {
                "The site is temporarily unavailable. Please come back soon.".to_string()
            }
        });
    MaintenanceContent { title, text }
}

/// Strip a leading `BASE_URL` prefix from `path` while preserving the remainder.
pub fn strip_base_url<'a>(path: &'a str, base_url: &str) -> &'a str {
    let base = base_url.trim_end_matches('/');
    if !base.is_empty()
        && (path == base
            || (path.starts_with(base) && path.as_bytes().get(base.len()) == Some(&b'/')))
    {
        &path[base.len()..]
    } else {
        path
    }
}

/// True when `request_path` targets an auth route allowed through during maintenance without 503
/// (so admins can sign in; `/pages/maintenance` itself still receives HTTP 503).
/// Exact port of `includes/spa-shell.php::spaIsMaintenanceAuthBypassPath()`.
pub fn is_maintenance_auth_bypass_path(request_path: &str, base_url: &str) -> bool {
    let rel = strip_base_url(request_path, base_url);
    let trimmed = format!("/{}", rel.trim_end_matches('/').trim_start_matches('/'));
    trimmed == "/pages/login"
}

/// Whether maintenance mode (`503` + `Retry-After: 3600`) must be enforced for a web page request.
pub fn should_enforce_maintenance(
    settings: &HashMap<String, String>,
    is_effective_admin: bool,
    request_path: &str,
    base_url: &str,
) -> bool {
    is_maintenance_enabled(settings)
        && !is_effective_admin
        && !is_maintenance_auth_bypass_path(request_path, base_url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maintenance_bypass_and_enforcement() {
        assert!(is_maintenance_auth_bypass_path("/pages/login", ""));
        assert!(is_maintenance_auth_bypass_path("/sub/pages/login/", "/sub"));
        assert!(!is_maintenance_auth_bypass_path("/sub/pages/register/", "/sub"));
        assert!(!is_maintenance_auth_bypass_path("/pages/maintenance", ""));
        assert!(!is_maintenance_auth_bypass_path("/pages/decks", ""));
        assert!(!is_maintenance_auth_bypass_path("/pages/login/extra", ""));

        let settings = HashMap::from([("maintenance_enabled".into(), "1".into())]);
        assert!(should_enforce_maintenance(&settings, false, "/pages/decks", ""));
        assert!(!should_enforce_maintenance(&settings, true, "/pages/decks", ""));
        assert!(!should_enforce_maintenance(&settings, false, "/pages/login", ""));
    }
}
