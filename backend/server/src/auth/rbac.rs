use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use sql_macros::sql;
use sqlx::Row;

use crate::auth::cipher::{constant_time_eq, sha256_hex};
use crate::auth::session::{SessionData, parse_timestamp_setting};
use crate::db::Database;

/// Canonical core admin section keys matching `includes/functions.php::adminSections()`.
pub const CORE_ADMIN_SECTIONS: &[(&str, &str)] = &[
    ("dashboard", "Dashboard"),
    ("news", "News"),
    ("categories", "News Categories"),
    ("rss", "RSS Feeds"),
    ("banner", "Banner"),
    ("announcement", "Announcement"),
    ("logo", "Logo"),
    ("footer", "Footer"),
    ("privacy", "Privacy"),
    ("shortcodes", "Shortcodes"),
    ("nav", "Navigation"),
    ("sidebar", "Sidebar"),
    ("user-menu", "User Menu"),
    ("users", "Users"),
    ("groups", "Groups"),
    ("maintenance", "Maintenance"),
    ("settings", "Settings"),
    ("projects", "Projects"),
    ("project-categories", "Project Categories"),
    ("community-builders", "Community Builders"),
    ("homepage", "Homepage"),
    ("pages", "Pages"),
    ("media", "Media Library"),
    ("features", "Features"),
];

/// The card referential (sections `cardref-*`) is not granted by the site's groups but by Keycloak: the realm
/// roles the organisation's groups give. The site only shows the matching pages; CardApi checks the roles again,
/// in the token each call carries. Keep in step with CardApi's `Access:Roles`.
const CARD_ROLE_SECTIONS: &[(&str, &[&str])] = &[
    (
        "cards-edit",
        &[
            "cardref-cards",
            "cardref-effects",
            "cardref-catalog",
            "cardref-lore",
            "cardref-rulings",
            "cardref-history",
            "cardref-releases",
            "cardref-index",
        ],
    ),
    ("cards-lore", &["cardref-lore", "cardref-history"]),
    (
        "cards-bans",
        &["cardref-banlists", "cardref-formats", "cardref-history"],
    ),
];

pub fn is_card_section(section: &str) -> bool {
    section.starts_with("cardref-")
}

/// The `cardref-*` sections opened by the realm roles of an access token received from Keycloak. The signature is
/// not checked here: this only chooses what the admin shows, the APIs check the token themselves.
pub fn card_sections_of_token(access_token: &str) -> Vec<&'static str> {
    #[derive(Default, Deserialize)]
    struct RealmAccess {
        #[serde(default)]
        roles: Vec<String>,
    }
    #[derive(Deserialize)]
    struct Claims {
        #[serde(default)]
        realm_access: RealmAccess,
    }
    let roles = access_token
        .split('.')
        .nth(1)
        .and_then(|payload| URL_SAFE_NO_PAD.decode(payload).ok())
        .and_then(|json| serde_json::from_slice::<Claims>(&json).ok())
        .map(|claims| claims.realm_access.roles)
        .unwrap_or_default();
    let mut sections = Vec::new();
    for (role, opened) in CARD_ROLE_SECTIONS {
        if roles.iter().any(|r| r == role) {
            for section in *opened {
                if !sections.contains(section) {
                    sections.push(*section);
                }
            }
        }
    }
    sections
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct UserGroup {
    pub id: i64,
    pub name: String,
    pub slug: String,
    pub color: String,
    pub icon: String,
    pub can_access_admin: bool,
    pub can_delete: bool,
    pub can_publish: bool,
    pub can_create: bool,
    pub can_edit: bool,
    pub can_readonly_all: bool,
    pub can_preview: bool,
    pub sections: Vec<String>,
}

/// Intersect a previewed group with the caller's real group so a non-super-admin
/// with `can_preview` can NEVER escalate permissions or sections via preview.
/// Exact port of `includes/functions.php::adminClampPreviewGroup()`.
pub fn clamp_preview_group(previewed: &UserGroup, real: &UserGroup) -> UserGroup {
    let mut clamped = previewed.clone();
    clamped.can_access_admin = previewed.can_access_admin && real.can_access_admin;
    clamped.can_delete = previewed.can_delete && real.can_delete;
    clamped.can_publish = previewed.can_publish && real.can_publish;
    clamped.can_create = previewed.can_create && real.can_create;
    clamped.can_edit = previewed.can_edit && real.can_edit;
    clamped.can_readonly_all = previewed.can_readonly_all && real.can_readonly_all;
    clamped.can_preview = previewed.can_preview && real.can_preview;
    clamped.sections = previewed
        .sections
        .iter()
        .filter(|s| real.sections.iter().any(|rs| rs == *s))
        .cloned()
        .collect();
    clamped
}

/// Resolved RBAC view for the current request, strictly separating `real_group`
/// from `effective_group` (so previewing a lower-privileged group never locks an
/// admin out of `/admin` or "Exit preview", matching `tests/AdminGroupPreviewTest.php`).
#[derive(Debug, Clone, Default)]
pub struct AdminAccess {
    pub is_super_admin: bool,
    pub real_group: Option<UserGroup>,
    pub effective_group: Option<UserGroup>,
    pub is_previewing: bool,
    /// What the caller's Keycloak roles open ([`card_sections_of_token`]), group preview or not.
    card_sections: Vec<&'static str>,
}

impl AdminAccess {
    /// Construct RBAC state from resolved super-admin validity, real group, and optional previewed group.
    pub fn resolve(
        is_super_admin: bool,
        real_group: Option<UserGroup>,
        preview_group: Option<UserGroup>,
    ) -> Self {
        let can_preview =
            is_super_admin || real_group.as_ref().is_some_and(|g| g.can_preview);
        let is_previewing = can_preview && preview_group.is_some();

        let effective_group = if is_previewing {
            match (is_super_admin, preview_group, &real_group) {
                (true, Some(pg), _) => Some(pg),
                (false, Some(pg), Some(rg)) => Some(clamp_preview_group(&pg, rg)),
                _ => None,
            }
        } else {
            real_group.clone()
        };

        Self {
            is_super_admin,
            real_group,
            effective_group,
            is_previewing,
            card_sections: Vec::new(),
        }
    }

    pub fn with_card_sections(mut self, card_sections: Vec<&'static str>) -> Self {
        self.card_sections = card_sections;
        self
    }

    /// The same caller, previewing `preview_group` or back to their own rights.
    pub fn with_preview(&self, preview_group: Option<UserGroup>) -> Self {
        Self::resolve(self.is_super_admin, self.real_group.clone(), preview_group)
            .with_card_sections(self.card_sections.clone())
    }

    /// The `cardref-*` sections open now: none while previewing a group, which has no Keycloak role.
    pub fn card_sections(&self) -> &[&'static str] {
        if self.is_previewing {
            &[]
        } else {
            &self.card_sections
        }
    }

    pub fn can_preview_groups(&self) -> bool {
        self.is_super_admin || self.real_group.as_ref().is_some_and(|g| g.can_preview)
    }

    /// Real admin panel access (`canViewAdminPanel()` / `requireAdmin()`).
    /// Always checks real group, never the previewed group. A Keycloak role on the cards is enough.
    pub fn can_view_admin_panel(&self) -> bool {
        self.is_super_admin
            || self
                .real_group
                .as_ref()
                .is_some_and(|g| g.can_access_admin)
            || !self.card_sections.is_empty()
    }

    /// Effective admin panel access (`canViewAdminPanelEffective()`), used for public-site
    /// hidden-page visibility and maintenance bypasses. Respects active group preview.
    pub fn can_view_admin_panel_effective(&self) -> bool {
        if self.is_previewing {
            self.effective_group
                .as_ref()
                .is_some_and(|g| g.can_access_admin)
        } else {
            self.can_view_admin_panel()
        }
    }

    /// Section visibility (`adminHasSection($section)`).
    pub fn has_section(&self, section: &str) -> bool {
        if is_card_section(section) {
            return self.card_sections().contains(&section);
        }
        if self.is_super_admin && !self.is_previewing {
            return true;
        }
        let Some(ref g) = self.effective_group else {
            return false;
        };
        if !g.can_access_admin {
            return false;
        }
        if g.can_readonly_all {
            return true;
        }
        g.sections.iter().any(|s| s == section)
    }

    /// Shared fail-closed capability gate (`adminCan{Create,Edit,Delete,Publish}`).
    /// Rejects empty section and sections not explicitly granted to the effective group
    /// (even when `can_readonly_all` is true — read-only-all never grants write capabilities!).
    /// A Keycloak role on the cards gives every capability on the sections it opens.
    fn check_write_cap(&self, section: &str, cap: fn(&UserGroup) -> bool) -> bool {
        if is_card_section(section) {
            return self.card_sections().contains(&section);
        }
        if self.is_super_admin && !self.is_previewing {
            return true;
        }
        let Some(ref g) = self.effective_group else {
            return false;
        };
        if !g.can_access_admin || section.is_empty() {
            return false;
        }
        if !g.sections.iter().any(|s| s == section) {
            return false;
        }
        cap(g)
    }

    pub fn can_create(&self, section: &str) -> bool {
        self.check_write_cap(section, |g| g.can_create)
    }

    pub fn can_edit(&self, section: &str) -> bool {
        self.check_write_cap(section, |g| g.can_edit)
    }

    pub fn can_delete(&self, section: &str) -> bool {
        self.check_write_cap(section, |g| g.can_delete)
    }

    pub fn can_publish(&self, section: &str) -> bool {
        self.check_write_cap(section, |g| g.can_publish)
    }
}

/// Validate a break-glass local Super Admin session against `ac_global_logout`,
/// `kc_force_logout_at`, and `{users}` DB state (`is_admin = 1`, non-null
/// `admin_password_hash`, and matching 16-char `admin_pw_fp`).
/// Exact port of `includes/functions.php::adminSessionIsValid()`.
pub async fn verify_admin_session(
    session: &SessionData,
    global_logout_cookie: Option<&str>,
    force_logout_setting: &str,
    db: Option<&Database>,
) -> bool {
    if !session.admin_logged_in {
        return false;
    }
    let logged_in_at = if session.admin_logged_in_at > 0 {
        session.admin_logged_in_at
    } else {
        session.local_logged_in_at
    };
    if !session.global_logout_is_valid(global_logout_cookie) {
        return false;
    }
    if let Some(raw) = global_logout_cookie {
        let logout_at = raw.trim().parse::<i64>().unwrap_or(0);
        if logout_at > 0 && logged_in_at <= logout_at {
            return false;
        }
    }
    let force_at = parse_timestamp_setting(force_logout_setting);
    if force_at > 0 && logged_in_at <= force_at {
        return false;
    }

    let Some(db) = db else {
        // DB-less unit test mock compatibility (mirrors CoreSecurityRegressionsTest RAA-002).
        return true;
    };

    let uid = session.user_id.unwrap_or(0);
    let admin_username = session
        .admin_username
        .as_deref()
        .map(str::trim)
        .unwrap_or("");
    let pw_fp = session.admin_pw_fp.as_deref().unwrap_or("");
    if uid <= 0 && admin_username.is_empty() {
        return false;
    }

    let row = if uid > 0 {
        let sql = db.q(sql!("SELECT is_admin, admin_password_hash FROM {users} WHERE id = ? LIMIT 1"));
        sqlx::query(&sql).bind(uid).fetch_optional(db.pool()).await
    } else {
        let sql = db.q(sql!(
            "SELECT is_admin, admin_password_hash FROM {users} WHERE admin_username = ? LIMIT 1"
        ));
        sqlx::query(&sql)
            .bind(admin_username)
            .fetch_optional(db.pool())
            .await
    };

    let Ok(Some(row)) = row else {
        return false;
    };
    let is_admin: i8 = row.try_get(0).unwrap_or(0);
    let hash: Option<String> = row.try_get(1).ok().flatten();
    let Some(hash) = hash.filter(|h| !h.is_empty()) else {
        return false;
    };
    if is_admin != 1 {
        return false;
    }
    if !pw_fp.is_empty() {
        let expected_fp = &sha256_hex(&hash)[..16];
        if !constant_time_eq(expected_fp, pw_fp) {
            return false;
        }
    }
    true
}

pub async fn load_real_user_group(db: &Database, user_id: i64) -> Option<UserGroup> {
    if user_id <= 0 {
        return None;
    }
    let sql = db.q(sql!(
        "SELECT g.id, g.name, g.slug, g.color, g.icon, \
                g.can_access_admin, g.can_delete, g.can_publish, g.can_create, \
                g.can_edit, g.can_readonly_all, g.can_preview, \
                CAST(GROUP_CONCAT(p.section SEPARATOR ',') AS CHAR) AS sections \
         FROM {users} u \
         JOIN {user_groups} g ON g.id = u.group_id \
         LEFT JOIN {group_permissions} p ON p.group_id = g.id \
         WHERE u.id = ? \
         GROUP BY g.id"
    ));
    let row = sqlx::query(&sql)
        .bind(user_id)
        .fetch_optional(db.pool())
        .await
        .ok()??;
    Some(row_to_group(&row))
}

pub async fn load_group_by_id(db: &Database, group_id: i64) -> Option<UserGroup> {
    if group_id <= 0 {
        return None;
    }
    let sql = db.q(sql!(
        "SELECT g.id, g.name, g.slug, g.color, g.icon, \
                g.can_access_admin, g.can_delete, g.can_publish, g.can_create, \
                g.can_edit, g.can_readonly_all, g.can_preview, \
                CAST(GROUP_CONCAT(p.section SEPARATOR ',') AS CHAR) AS sections \
         FROM {user_groups} g \
         LEFT JOIN {group_permissions} p ON p.group_id = g.id \
         WHERE g.id = ? \
         GROUP BY g.id"
    ));
    let row = sqlx::query(&sql)
        .bind(group_id)
        .fetch_optional(db.pool())
        .await
        .ok()??;
    Some(row_to_group(&row))
}

fn row_to_group(row: &sqlx::mysql::MySqlRow) -> UserGroup {
    let sections_raw: Option<String> = row
        .try_get::<Option<String>, _>("sections")
        .ok()
        .flatten()
        .or_else(|| {
            row.try_get::<Option<Vec<u8>>, _>("sections")
                .ok()
                .flatten()
                .and_then(|b| String::from_utf8(b).ok())
        });
    let sections = sections_raw
        .map(|s| {
            s.split(',')
                .map(|x| x.trim().to_string())
                .filter(|x| !x.is_empty())
                .collect()
        })
        .unwrap_or_default();
    UserGroup {
        id: row.try_get::<i32, _>("id").map(i64::from).unwrap_or(0),
        name: row.try_get("name").unwrap_or_default(),
        slug: row.try_get("slug").unwrap_or_default(),
        color: row.try_get("color").unwrap_or_else(|_| "#6b7280".into()),
        icon: row.try_get("icon").unwrap_or_default(),
        can_access_admin: row.try_get::<i8, _>("can_access_admin").unwrap_or(0) != 0,
        can_delete: row.try_get::<i8, _>("can_delete").unwrap_or(0) != 0,
        can_publish: row.try_get::<i8, _>("can_publish").unwrap_or(0) != 0,
        can_create: row.try_get::<i8, _>("can_create").unwrap_or(1) != 0,
        can_edit: row.try_get::<i8, _>("can_edit").unwrap_or(1) != 0,
        can_readonly_all: row.try_get::<i8, _>("can_readonly_all").unwrap_or(0) != 0,
        can_preview: row.try_get::<i8, _>("can_preview").unwrap_or(0) != 0,
        sections,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn editor_group() -> UserGroup {
        UserGroup {
            id: 2,
            name: "Editors".into(),
            slug: "editors".into(),
            can_access_admin: true,
            can_delete: false,
            can_publish: false,
            can_create: true,
            can_edit: true,
            can_readonly_all: false,
            can_preview: true,
            sections: vec!["news".into(), "banner".into()],
            ..Default::default()
        }
    }

    fn full_admin_group() -> UserGroup {
        UserGroup {
            id: 1,
            name: "Admin".into(),
            slug: "admin".into(),
            can_access_admin: true,
            can_delete: true,
            can_publish: true,
            can_create: true,
            can_edit: true,
            can_readonly_all: true,
            can_preview: true,
            sections: vec!["news".into(), "features".into(), "users".into()],
            ..Default::default()
        }
    }

    fn regular_users_group() -> UserGroup {
        UserGroup {
            id: 3,
            name: "Users".into(),
            slug: "users".into(),
            can_access_admin: false,
            can_create: true,
            can_edit: true,
            sections: vec!["news".into()],
            ..Default::default()
        }
    }

    #[test]
    fn preview_clamping_prevents_escalation() {
        let clamped = clamp_preview_group(&full_admin_group(), &editor_group());
        assert!(!clamped.can_delete);
        assert!(!clamped.can_readonly_all);
        assert!(clamped.can_edit);
        assert_eq!(clamped.sections, vec!["news"]);

        let access = AdminAccess::resolve(false, Some(editor_group()), Some(full_admin_group()));
        assert!(access.is_previewing);
        assert!(access.can_view_admin_panel());
        assert!(access.has_section("news"));
        assert!(!access.has_section("users"));
        assert!(!access.can_delete("news"));
        assert!(access.can_edit("news"));
    }

    #[test]
    fn previewing_non_admin_group_updates_effective_without_locking_out_real_panel() {
        let access = AdminAccess::resolve(true, None, Some(regular_users_group()));
        assert!(access.is_previewing);
        assert!(access.can_view_admin_panel());
        assert!(!access.can_view_admin_panel_effective());
        assert!(!access.has_section("news"));
        assert!(!access.can_edit("news"));
    }

    #[test]
    fn fail_closed_on_empty_section_and_readonly_all_cannot_write() {
        let mut ro_group = editor_group();
        ro_group.can_readonly_all = true;
        ro_group.can_delete = true;
        let access = AdminAccess::resolve(false, Some(ro_group), None);
        assert!(access.has_section("users")); // readonly_all grants read visibility
        assert!(!access.can_edit("users")); // not in own sections -> denied
        assert!(!access.can_edit("")); // empty section -> fail-closed
        assert!(!access.can_create(""));
        assert!(!access.can_delete(""));
        assert!(!access.can_publish(""));
        assert!(access.can_edit("news")); // own section -> allowed

        // Super admin NOT previewing succeeds even on empty section
        let sa = AdminAccess::resolve(true, None, None);
        assert!(sa.can_edit(""));
        assert!(sa.has_section("anything"));

        // Non-admin Users group with can_create=true cannot create anything (WPC-002)
        let user = AdminAccess::resolve(false, Some(regular_users_group()), None);
        assert!(!user.can_create("news"));
        assert!(!user.can_edit("news"));
    }

    #[test]
    fn card_sections_come_from_keycloak_roles_only() {
        let token = |claims: serde_json::Value| {
            format!("h.{}.s", URL_SAFE_NO_PAD.encode(claims.to_string()))
        };
        let roles =
            |r: &[&str]| card_sections_of_token(&token(serde_json::json!({ "realm_access": { "roles": r } })));
        assert!(card_sections_of_token("opaque").is_empty());
        assert!(card_sections_of_token(&token(serde_json::json!({ "sub": "x" }))).is_empty());
        assert!(roles(&["tumult-beta"]).is_empty());

        // Lore only, without any site group: the admin opens, on these pages alone.
        let lore = AdminAccess::resolve(false, None, None).with_card_sections(roles(&["cards-lore"]));
        assert!(lore.can_view_admin_panel() && lore.can_view_admin_panel_effective());
        assert!(lore.can_edit("cardref-lore") && lore.has_section("cardref-history"));
        assert!(!lore.has_section("cardref-cards") && !lore.can_edit("cardref-banlists"));
        assert!(!lore.has_section("news") && !lore.can_edit("news") && !lore.can_edit(""));

        let edit = AdminAccess::resolve(false, None, None).with_card_sections(roles(&["cards-edit"]));
        assert!(edit.can_publish("cardref-cards") && edit.can_delete("cardref-catalog"));
        assert!(!edit.has_section("cardref-banlists") && !edit.has_section("cardref-formats"));
        let bans = AdminAccess::resolve(false, None, None).with_card_sections(roles(&["cards-bans"]));
        assert!(bans.can_edit("cardref-banlists") && bans.can_edit("cardref-formats"));
        assert!(!bans.has_section("cardref-cards"));

        // Neither a site group, even one that lists them or reads everything, nor the local super admin.
        let mut group = full_admin_group();
        group.sections.push("cardref-cards".into());
        let grouped = AdminAccess::resolve(false, Some(group), None);
        assert!(!grouped.has_section("cardref-cards") && !grouped.can_edit("cardref-cards"));
        assert!(!AdminAccess::resolve(true, None, None).has_section("cardref-cards"));

        // Hidden while previewing a group, back afterwards.
        let alice = AdminAccess::resolve(false, Some(full_admin_group()), None)
            .with_card_sections(roles(&["cards-edit", "cards-bans"]));
        let preview = alice.with_preview(Some(editor_group()));
        assert!(!preview.has_section("cardref-cards") && preview.can_view_admin_panel());
        assert!(preview.with_preview(None).can_edit("cardref-cards"));
    }
}
