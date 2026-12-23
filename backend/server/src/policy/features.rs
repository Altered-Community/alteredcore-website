use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use anyhow::{Context, Result};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Embedded copy of `includes/features-manifest.json` used as fallback when no
/// manifest file exists at the configured disk path (e.g. unit tests or standalone binaries).
const DEFAULT_MANIFEST_JSON: &str = include_str!("../../../../includes/features-manifest.json");

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FeaturesManifest {
    pub version: u32,
    pub features: BTreeMap<String, FeatureDefinition>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FeatureDefinition {
    pub name: String,
    #[serde(default)]
    pub description_en: String,
    #[serde(default)]
    pub description_fr: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub dir: Option<String>,
    #[serde(default)]
    pub core: bool,
    #[serde(default)]
    pub services: Vec<String>,
    #[serde(default)]
    pub optional_services: Vec<String>,
    #[serde(default)]
    pub proxy_services: Vec<String>,
    #[serde(default)]
    pub anonymous_proxy_get: HashMap<String, Vec<String>>,
    #[serde(default)]
    pub feedback_services: BTreeMap<String, FeatureFeedbackServiceDef>,
    #[serde(default)]
    pub core_admin_sections: Vec<String>,
    #[serde(default)]
    pub slug_aliases: Vec<Vec<String>>,
    #[serde(default)]
    pub pages: Vec<FeaturePageDef>,
    #[serde(default)]
    pub admin: Vec<FeatureAdminSectionDef>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FeatureFeedbackServiceDef {
    #[serde(default)]
    pub gh_label: String,
    #[serde(default)]
    pub body_name: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FeaturePageDef {
    pub slug: String,
    #[serde(default)]
    pub title_en: String,
    #[serde(default)]
    pub title_fr: String,
    #[serde(default)]
    pub raw_php: bool,
    #[serde(default)]
    pub admin_only: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct FeatureAdminSectionDef {
    pub section: String,
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub label_en: String,
    #[serde(default)]
    pub label_fr: String,
    #[serde(default)]
    pub icon: String,
    #[serde(default)]
    pub hide_in_nav: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct FeaturePageInfo {
    pub feature_id: String,
    pub feature_name: String,
    pub feature_icon: String,
    pub feature_active: bool,
    pub slug: String,
    pub title_en: String,
    pub title_fr: String,
    pub raw_php: bool,
    pub admin_only: bool,
}

/// Canonical manifest registry loaded once at startup from `includes/features-manifest.json`.
#[derive(Debug, Clone)]
pub struct FeatureRegistry {
    manifest: FeaturesManifest,
    alias_groups: Vec<Vec<String>>,
    known_page_slugs: HashSet<String>,
    anonymous_proxy_get_regexes: HashMap<String, Vec<Regex>>,
}

impl FeatureRegistry {
    pub fn load(path: &Path) -> Result<Self> {
        let raw = if path.is_file() {
            std::fs::read_to_string(path)
                .with_context(|| format!("read features manifest {}", path.display()))?
        } else {
            DEFAULT_MANIFEST_JSON.to_string()
        };
        Self::from_json(&raw)
    }

    pub fn embedded_default() -> Self {
        Self::from_json(DEFAULT_MANIFEST_JSON).expect("embedded features-manifest.json is valid")
    }

    pub fn from_json(raw: &str) -> Result<Self> {
        let manifest: FeaturesManifest =
            serde_json::from_str(raw).context("parse features-manifest.json")?;
        let mut alias_groups = Vec::new();
        let mut raw_slugs = Vec::new();
        let mut anon_patterns: HashMap<String, Vec<Regex>> = HashMap::new();

        for feat in manifest.features.values() {
            for g in &feat.slug_aliases {
                alias_groups.push(g.clone());
            }
            for page in &feat.pages {
                if !page.slug.is_empty() {
                    raw_slugs.push(page.slug.to_ascii_lowercase());
                }
            }
            for (svc, rules) in &feat.anonymous_proxy_get {
                let entry = anon_patterns.entry(svc.clone()).or_default();
                for rx in rules {
                    if let Ok(compiled) = Regex::new(rx) {
                        entry.push(compiled);
                    }
                }
            }
        }
        let known_page_slugs = expand_slugs(&raw_slugs, &alias_groups);

        Ok(Self {
            manifest,
            alias_groups,
            known_page_slugs,
            anonymous_proxy_get_regexes: anon_patterns,
        })
    }

    pub fn definitions(&self) -> &BTreeMap<String, FeatureDefinition> {
        &self.manifest.features
    }

    pub fn alias_groups(&self) -> &[Vec<String>] {
        &self.alias_groups
    }

    pub fn known_page_slugs(&self) -> &HashSet<String> {
        &self.known_page_slugs
    }

    /// All feature admin section keys declared in the manifest.
    pub fn all_feature_admin_section_keys(&self) -> Vec<String> {
        let mut out = Vec::new();
        for feat in self.manifest.features.values() {
            for sec in &feat.admin {
                if !out.contains(&sec.section) {
                    out.push(sec.section.clone());
                }
            }
        }
        out
    }

    /// Whether `/api/v1/services/{service}/{path}` allows anonymous GET fallback per manifest rules.
    pub fn allows_anonymous_proxy_get(&self, service: &str, method: &str, path: &str) -> bool {
        if !method.eq_ignore_ascii_case("GET") {
            return false;
        }
        let clean = path.trim_start_matches('/');
        self.anonymous_proxy_get_regexes
            .get(service)
            .is_some_and(|list| list.iter().any(|re| re.is_match(clean)))
    }

    /// Build a point-in-time `FeaturePolicy` snapshot from `site_settings` (`features_disabled`,
    /// `plugin_pages_hidden`) and request context.
    pub fn evaluate(
        &self,
        settings: &HashMap<String, String>,
        is_admin: bool,
        base_url: &str,
        server_host: &str,
    ) -> FeaturePolicy {
        let disabled_raw: Vec<String> = settings
            .get("features_disabled")
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default();
        let hidden_raw: Vec<String> = settings
            .get("plugin_pages_hidden")
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default();
        self.from_snapshot(&disabled_raw, &hidden_raw, is_admin, base_url, server_host)
    }

    /// Pure deterministic constructor matching `FeaturePolicy::fromSnapshot()`.
    pub fn from_snapshot(
        &self,
        disabled_feature_ids: &[String],
        hidden_page_slugs: &[String],
        is_admin: bool,
        base_url: &str,
        server_host: &str,
    ) -> FeaturePolicy {
        let mut clean_ids: Vec<String> = disabled_feature_ids
            .iter()
            .filter(|id| !id.is_empty() && self.manifest.features.contains_key(*id))
            .cloned()
            .collect();
        clean_ids.sort();
        clean_ids.dedup();
        let disabled_feature_set: HashSet<String> = clean_ids.iter().cloned().collect();

        let mut clean_hidden: Vec<String> = hidden_page_slugs
            .iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| {
                !s.is_empty()
                    && (self.known_page_slugs.is_empty() || self.known_page_slugs.contains(s))
            })
            .collect();
        clean_hidden.sort();
        clean_hidden.dedup();

        let mut disabled_raw_slugs = Vec::new();
        for (id, feat) in &self.manifest.features {
            if disabled_feature_set.contains(id) {
                for page in &feat.pages {
                    if !page.slug.is_empty() {
                        disabled_raw_slugs.push(page.slug.clone());
                    }
                }
            }
        }
        disabled_raw_slugs.sort();
        disabled_raw_slugs.dedup();

        let disabled_slug_set = expand_slugs(&disabled_raw_slugs, &self.alias_groups);
        let hidden_slug_set = expand_slugs(&clean_hidden, &self.alias_groups);
        let blocked_slug_set = if is_admin {
            disabled_slug_set.clone()
        } else {
            disabled_slug_set
                .union(&hidden_slug_set)
                .cloned()
                .collect()
        };

        let host = strip_port_lower(server_host);

        FeaturePolicy {
            registry: self.clone(),
            disabled_feature_ids: clean_ids,
            disabled_feature_set,
            hidden_page_slugs: clean_hidden,
            disabled_raw_slugs,
            disabled_slug_set,
            hidden_slug_set,
            blocked_slug_set,
            is_admin,
            base_url: base_url.trim_end_matches('/').to_string(),
            server_host: host,
        }
    }

    /// Pure computation of next `plugin_pages_hidden` list after toggling `slug`.
    /// Exact port of `FeaturePolicy::computeToggledHiddenSlugs()`.
    pub fn compute_toggled_hidden_slugs(
        &self,
        current_hidden: &[String],
        slug: &str,
    ) -> Option<Vec<String>> {
        let slug = slug.trim().to_ascii_lowercase();
        if slug.is_empty() || !self.known_page_slugs.contains(&slug) {
            return None;
        }
        let mut hidden_list: Vec<String> = current_hidden
            .iter()
            .map(|h| h.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        hidden_list.sort();
        hidden_list.dedup();

        let effective = expand_slugs(&hidden_list, &self.alias_groups);
        let mut next = if effective.contains(&slug) {
            let to_remove = expand_slugs(&[slug], &self.alias_groups);
            hidden_list
                .into_iter()
                .filter(|s| !to_remove.contains(s))
                .collect::<Vec<_>>()
        } else {
            let mut v = hidden_list;
            v.push(slug);
            v
        };
        next.sort();
        next.dedup();
        Some(next)
    }
}

/// Request-scoped evaluated Feature Policy (exact port of `includes/FeaturePolicy.php`).
#[derive(Debug, Clone)]
pub struct FeaturePolicy {
    registry: FeatureRegistry,
    disabled_feature_ids: Vec<String>,
    disabled_feature_set: HashSet<String>,
    hidden_page_slugs: Vec<String>,
    disabled_raw_slugs: Vec<String>,
    disabled_slug_set: HashSet<String>,
    hidden_slug_set: HashSet<String>,
    blocked_slug_set: HashSet<String>,
    is_admin: bool,
    base_url: String,
    server_host: String,
}

impl FeaturePolicy {
    pub fn disabled_feature_ids(&self) -> &[String] {
        &self.disabled_feature_ids
    }

    pub fn hidden_page_slugs(&self) -> &[String] {
        &self.hidden_page_slugs
    }

    pub fn disabled_feature_page_slugs_raw(&self) -> &[String] {
        &self.disabled_raw_slugs
    }

    pub fn disabled_slug_set(&self) -> &HashSet<String> {
        &self.disabled_slug_set
    }

    pub fn hidden_slug_set(&self) -> &HashSet<String> {
        &self.hidden_slug_set
    }

    pub fn blocked_slug_set(&self) -> &HashSet<String> {
        &self.blocked_slug_set
    }

    pub fn is_admin(&self) -> bool {
        self.is_admin
    }

    pub fn is_feature_active(&self, feature_id: &str) -> bool {
        self.registry.manifest.features.contains_key(feature_id)
            && !self.disabled_feature_set.contains(feature_id)
    }

    pub fn is_page_disabled(&self, slug: &str) -> bool {
        self.disabled_slug_set
            .contains(&slug.trim().to_ascii_lowercase())
    }

    pub fn is_page_blocked(&self, slug: &str) -> bool {
        self.blocked_slug_set
            .contains(&slug.trim().to_ascii_lowercase())
    }

    pub fn is_service_available(&self, proxy_service: &str) -> bool {
        let mut owned = false;
        for (id, feat) in &self.registry.manifest.features {
            if feat.proxy_services.iter().any(|s| s == proxy_service) {
                owned = true;
                if !self.disabled_feature_set.contains(id) {
                    return true;
                }
            }
        }
        !owned
    }

    pub fn is_core_admin_section_active(&self, section: &str) -> bool {
        let mut owned = false;
        for (id, feat) in &self.registry.manifest.features {
            if feat.core_admin_sections.iter().any(|s| s == section) {
                owned = true;
                if !self.disabled_feature_set.contains(id) {
                    return true;
                }
            }
        }
        !owned
    }

    pub fn url_page_slug(&self, url: &str) -> Option<String> {
        extract_url_page_slug(url, &self.base_url, &self.server_host)
    }

    pub fn is_url_blocked(&self, url: &str) -> bool {
        if self.blocked_slug_set.is_empty() {
            return false;
        }
        self.url_page_slug(url)
            .is_some_and(|slug| self.blocked_slug_set.contains(&slug))
    }

    pub fn all_pages(&self) -> Vec<FeaturePageInfo> {
        let mut out = Vec::new();
        for (id, feat) in &self.registry.manifest.features {
            let is_active = !self.disabled_feature_set.contains(id);
            for p in &feat.pages {
                out.push(FeaturePageInfo {
                    feature_id: id.clone(),
                    feature_name: feat.name.clone(),
                    feature_icon: feat.icon.clone(),
                    feature_active: is_active,
                    slug: p.slug.clone(),
                    title_en: p.title_en.clone(),
                    title_fr: p.title_fr.clone(),
                    raw_php: p.raw_php,
                    admin_only: p.admin_only,
                });
            }
        }
        out
    }

    /// Filter navigation tree recursively, dropping blocked links, emptied dropdowns,
    /// and orphan section headers / separators (exact port of `FeaturePolicy::filterNavItems`).
    pub fn filter_nav_items<F>(&self, items: &[RawNavItem], resolve_url: &F) -> Vec<SerializedNavItem>
    where
        F: Fn(&str, i64, bool) -> String,
    {
        let mut out = Vec::new();
        for item in items {
            let had_children = !item.children.is_empty();
            let children = if had_children {
                self.filter_nav_items(&item.children, resolve_url)
            } else {
                Vec::new()
            };
            let mut url = resolve_url(&item.url, item.id, item.is_iframe);

            let url_blocked = !item.is_section_header
                && !item.is_separator
                && !item.is_sidebar_toggle
                && (self.is_url_blocked(&item.url) || self.is_url_blocked(&url));

            if had_children {
                if children.is_empty() {
                    if url_blocked || item.url.is_empty() || item.url == "#" {
                        continue;
                    }
                } else if url_blocked {
                    url = "#".to_string();
                }
            } else if url_blocked {
                continue;
            }

            out.push(SerializedNavItem {
                id: item.id,
                label: item.label.clone(),
                description: item.description.clone(),
                url,
                icon: item.icon.clone(),
                hide_label: item.hide_label,
                is_blank: item.is_blank,
                is_iframe: item.is_iframe,
                is_fullwidth: item.is_fullwidth,
                is_sidebar_toggle: item.is_sidebar_toggle,
                is_section_header: item.is_section_header,
                is_separator: item.is_separator,
                children: if children.is_empty() {
                    None
                } else {
                    Some(children)
                },
            });
        }
        prune_orphan_structural(out)
    }

    pub fn filter_sidebar_items<F>(
        &self,
        items: &[RawSidebarItem],
        resolve_url: &F,
    ) -> Vec<SerializedSidebarItem>
    where
        F: Fn(&str, i64, bool) -> String,
    {
        let mut out = Vec::new();
        for item in items {
            let resolved = if item.url.is_empty() {
                "#".to_string()
            } else {
                resolve_url(&item.url, 0, false)
            };
            if !item.is_section_header
                && !item.is_separator
                && (self.is_url_blocked(&item.url) || self.is_url_blocked(&resolved))
            {
                continue;
            }
            out.push(SerializedSidebarItem {
                id: item.id,
                label: item.label.clone(),
                url: resolved,
                icon: item.icon.clone(),
                is_blank: item.is_blank,
                is_section_header: item.is_section_header,
                is_separator: item.is_separator,
            });
        }
        prune_orphan_structural(out)
    }

    pub fn filter_user_menu_items<F>(
        &self,
        items: &[RawUserMenuItem],
        resolve_url: &F,
    ) -> Vec<SerializedUserMenuItem>
    where
        F: Fn(&str, i64, bool) -> String,
    {
        let mut out = Vec::new();
        for item in items {
            match item.item_type.as_str() {
                "separator" => {
                    out.push(SerializedUserMenuItem {
                        item_type: "separator".to_string(),
                        system_key: None,
                        label: String::new(),
                        url: "#".to_string(),
                        icon: String::new(),
                        admin_only: false,
                    });
                }
                "system" | "link" => {
                    let admin_only = item.admin_only
                        || (item.item_type == "system"
                            && item.system_key.as_deref() == Some("admin"));
                    if admin_only && !self.is_admin {
                        continue;
                    }
                    let raw_url = item.url.as_deref().unwrap_or("");
                    let resolved = if raw_url.is_empty() {
                        "#".to_string()
                    } else {
                        resolve_url(raw_url, 0, false)
                    };
                    if item.item_type == "link"
                        && (self.is_url_blocked(raw_url) || self.is_url_blocked(&resolved))
                    {
                        continue;
                    }
                    out.push(SerializedUserMenuItem {
                        item_type: item.item_type.clone(),
                        system_key: item.system_key.clone(),
                        label: item.label.clone(),
                        url: resolved,
                        icon: item.icon.clone().unwrap_or_default(),
                        admin_only,
                    });
                }
                _ => continue,
            }
        }
        prune_orphan_user_menu_separators(out)
    }

    pub fn filter_footer_links(&self, links: Vec<FooterLinkItem>) -> Vec<FooterLinkItem> {
        links
            .into_iter()
            .filter(|l| !self.is_url_blocked(&l.url))
            .collect()
    }

    /// Clear a homepage banner CTA when its target URL points to a blocked feature.
    pub fn sanitize_banner(&self, mut banner: Value) -> Value {
        if let Some(obj) = banner.as_object_mut()
            && let Some(btn_url) = obj.get("btn_url").and_then(|v| v.as_str())
            && !btn_url.is_empty()
            && self.is_url_blocked(btn_url)
        {
            obj.insert("btn_url".into(), Value::String(String::new()));
            obj.insert("btn_label".into(), Value::String(String::new()));
        }
        banner
    }

    /// Neutralize an announcement link when its target URL points to a blocked feature.
    pub fn sanitize_announcement(&self, mut announcement: Option<Value>) -> Option<Value> {
        if let Some(Value::Object(ref mut obj)) = announcement
            && let Some(link_url) = obj.get("link_url").and_then(|v| v.as_str()).map(str::to_string)
            && !link_url.is_empty()
            && self.is_url_blocked(&link_url)
        {
            let text = obj
                .get("text")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let link_label = obj
                .get("link_label")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            if text.contains("{link}") {
                obj.insert(
                    "text".into(),
                    Value::String(text.replace("{link}", &link_label)),
                );
            }
            obj.insert("link_url".into(), Value::String(String::new()));
            obj.insert("link_label".into(), Value::String(String::new()));
        }
        announcement
    }

    /// Unwrap `<a href="/pages/<blocked>">...</a>` anchors in rendered CMS HTML so prose
    /// stays intact while dead links to disabled features disappear.
    pub fn sanitize_html_links(&self, html: &str) -> String {
        if html.is_empty() || self.blocked_slug_set.is_empty() {
            return html.to_string();
        }
        content_html::sanitize_html_links(html, self)
    }
}

impl content_html::FeatureLinkPolicy for FeaturePolicy {
    fn is_url_blocked(&self, url: &str) -> bool {
        FeaturePolicy::is_url_blocked(self, url)
    }

    fn is_feature_enabled(&self, feature_id: &str) -> bool {
        self.is_feature_active(feature_id)
    }
}

/// Expand a list of slugs with their canonical/legacy aliases into a lookup set.
pub fn expand_slugs(raw_slugs: &[String], alias_groups: &[Vec<String>]) -> HashSet<String> {
    let mut set: HashSet<String> = raw_slugs
        .iter()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if set.is_empty() {
        return set;
    }
    for group in alias_groups {
        let hit = group
            .iter()
            .any(|cand| set.contains(&cand.to_ascii_lowercase()));
        if hit {
            for alias in group {
                let a = alias.to_ascii_lowercase();
                if !a.is_empty() {
                    set.insert(a);
                }
            }
        }
    }
    set
}

/// Extract the `/pages/<slug>` slug from a same-site URL, or `None` for external / non-page URLs.
/// Delegates to `content_html::extract_url_page_slug`.
pub fn extract_url_page_slug(url: &str, base_url: &str, server_host: &str) -> Option<String> {
    content_html::extract_url_page_slug(url, base_url, server_host)
}

fn strip_port_lower(host: &str) -> String {
    let t = host.trim().to_ascii_lowercase();
    if let Some((h, p)) = t.rsplit_once(':')
        && p.bytes().all(|b| b.is_ascii_digit())
    {
        return h.to_string();
    }
    t
}

trait StructuralItem {
    fn is_section_header(&self) -> bool;
    fn is_separator(&self) -> bool;
}

fn prune_orphan_structural<T: StructuralItem>(items: Vec<T>) -> Vec<T> {
    let mut pass1 = Vec::with_capacity(items.len());
    let len = items.len();
    let mut iter = items.into_iter().enumerate().peekable();
    // Collect header/separator flags first so we can look ahead cleanly.
    let mut all: Vec<T> = Vec::with_capacity(len);
    for (_, item) in iter.by_ref() {
        all.push(item);
    }
    let flags: Vec<(bool, bool)> = all
        .iter()
        .map(|i| (i.is_section_header(), i.is_separator()))
        .collect();
    for (idx, item) in all.into_iter().enumerate() {
        if flags[idx].0 {
            let has_content = flags
                .get(idx + 1)
                .is_some_and(|&(hdr, sep)| !hdr && !sep);
            if !has_content {
                continue;
            }
        }
        pass1.push(item);
    }

    let mut out: Vec<T> = Vec::with_capacity(pass1.len());
    for item in pass1 {
        if item.is_separator()
            && (out.is_empty() || out.last().is_some_and(StructuralItem::is_separator))
        {
            continue;
        }
        out.push(item);
    }
    while out.last().is_some_and(StructuralItem::is_separator) {
        out.pop();
    }
    out
}

fn prune_orphan_user_menu_separators(
    items: Vec<SerializedUserMenuItem>,
) -> Vec<SerializedUserMenuItem> {
    let mut clean: Vec<SerializedUserMenuItem> = Vec::with_capacity(items.len());
    for item in items {
        let is_sep = item.item_type == "separator";
        if is_sep && (clean.is_empty() || clean.last().is_some_and(|l| l.item_type == "separator"))
        {
            continue;
        }
        clean.push(item);
    }
    while clean.last().is_some_and(|l| l.item_type == "separator") {
        clean.pop();
    }
    clean
}

#[derive(Debug, Clone, Default)]
pub struct RawNavItem {
    pub id: i64,
    pub label: String,
    pub description: String,
    pub url: String,
    pub icon: String,
    pub hide_label: bool,
    pub is_blank: bool,
    pub is_iframe: bool,
    pub is_fullwidth: bool,
    pub is_sidebar_toggle: bool,
    pub is_section_header: bool,
    pub is_separator: bool,
    pub children: Vec<RawNavItem>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SerializedNavItem {
    pub id: i64,
    pub label: String,
    pub description: String,
    pub url: String,
    pub icon: String,
    pub hide_label: bool,
    pub is_blank: bool,
    pub is_iframe: bool,
    pub is_fullwidth: bool,
    pub is_sidebar_toggle: bool,
    pub is_section_header: bool,
    pub is_separator: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<SerializedNavItem>>,
}

impl StructuralItem for SerializedNavItem {
    fn is_section_header(&self) -> bool {
        self.is_section_header
    }
    fn is_separator(&self) -> bool {
        self.is_separator
    }
}

#[derive(Debug, Clone, Default)]
pub struct RawSidebarItem {
    pub id: i64,
    pub label: String,
    pub url: String,
    pub icon: String,
    pub is_blank: bool,
    pub is_section_header: bool,
    pub is_separator: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SerializedSidebarItem {
    pub id: i64,
    pub label: String,
    pub url: String,
    pub icon: String,
    pub is_blank: bool,
    pub is_section_header: bool,
    pub is_separator: bool,
}

impl StructuralItem for SerializedSidebarItem {
    fn is_section_header(&self) -> bool {
        self.is_section_header
    }
    fn is_separator(&self) -> bool {
        self.is_separator
    }
}

#[derive(Debug, Clone, Default)]
pub struct RawUserMenuItem {
    pub item_type: String,
    pub system_key: Option<String>,
    pub label: String,
    pub url: Option<String>,
    pub icon: Option<String>,
    pub admin_only: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SerializedUserMenuItem {
    #[serde(rename = "type")]
    pub item_type: String,
    pub system_key: Option<String>,
    pub label: String,
    pub url: String,
    pub icon: String,
    pub admin_only: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FooterLinkItem {
    pub id: i64,
    pub column: i32,
    pub label: String,
    pub url: String,
    pub icon: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manifest_loads_and_expands_aliases() {
        let reg = FeatureRegistry::embedded_default();
        assert!(reg.definitions().contains_key("cards"));
        assert!(reg.definitions().contains_key("rebuilder"));
        assert!(reg.definitions().contains_key("ownership"));

        let policy_guest =
            reg.from_snapshot(&["events".into()], &["ownership-history".into()], false, "", "");
        assert!(!policy_guest.is_feature_active("events"));
        assert!(policy_guest.is_page_disabled("events"));
        assert!(policy_guest.is_page_blocked("history"));
        assert!(policy_guest.is_page_blocked("ownership-history"));

        // Admin sees hidden pages, but disabled features stay blocked even for admins.
        let policy_admin =
            reg.from_snapshot(&["events".into()], &["ownership-history".into()], true, "", "");
        assert!(policy_admin.is_page_blocked("events"));
        assert!(!policy_admin.is_page_blocked("history"));
    }

    #[test]
    fn toggle_hidden_page_slug_unhides_alias_peers() {
        let reg = FeatureRegistry::embedded_default();
        let next = reg
            .compute_toggled_hidden_slugs(&["ownership-history".into()], "history")
            .unwrap();
        assert!(next.is_empty());

        let hidden = reg
            .compute_toggled_hidden_slugs(&[], "history")
            .unwrap();
        assert_eq!(hidden, vec!["history"]);

        assert!(reg.compute_toggled_hidden_slugs(&[], "nonexistent-slug").is_none());
    }

    #[test]
    fn proxy_service_ownership_and_anonymous_get_rules() {
        let reg = FeatureRegistry::embedded_default();
        // `decks` is owned by both `rebuilder` and `equinox-import`
        let p1 = reg.from_snapshot(&["rebuilder".into()], &[], false, "", "");
        assert!(p1.is_service_available("decks"));
        assert!(!p1.is_core_admin_section_active("community-builders"));

        let p2 = reg.from_snapshot(
            &["rebuilder".into(), "equinox-import".into()],
            &[],
            false,
            "",
            "",
        );
        assert!(!p2.is_service_available("decks"));

        assert!(reg.allows_anonymous_proxy_get("decks", "GET", "api/formats"));
        assert!(reg.allows_anonymous_proxy_get("decks", "GET", "api/decks/public?page=1"));
        assert!(reg.allows_anonymous_proxy_get("decks", "GET", "api/decks/abc-123"));
        assert!(!reg.allows_anonymous_proxy_get("decks", "POST", "api/decks/public"));
        assert!(!reg.allows_anonymous_proxy_get("decks", "GET", "api/decks/abc/export"));
        assert!(!reg.allows_anonymous_proxy_get("collection", "GET", "api/collection"));
    }

    #[test]
    fn nav_filtering_prunes_disabled_and_orphan_headers() {
        let reg = FeatureRegistry::embedded_default();
        let policy = reg.from_snapshot(
            &["events".into(), "tournaments".into(), "ownership".into()],
            &[],
            false,
            "",
            "",
        );
        let items = vec![
            RawNavItem {
                id: 1,
                label: "Events".into(),
                url: "/pages/events".into(),
                ..Default::default()
            },
            RawNavItem {
                id: 2,
                label: "Decks".into(),
                url: "/pages/decks".into(),
                children: vec![
                    RawNavItem {
                        id: 21,
                        label: "Decks".into(),
                        url: "#".into(),
                        is_section_header: true,
                        ..Default::default()
                    },
                    RawNavItem {
                        id: 22,
                        label: "Decks".into(),
                        url: "/pages/decks".into(),
                        ..Default::default()
                    },
                    RawNavItem {
                        id: 23,
                        label: "Competition".into(),
                        url: "#".into(),
                        is_section_header: true,
                        ..Default::default()
                    },
                    RawNavItem {
                        id: 24,
                        label: "Tournaments".into(),
                        url: "/pages/tournaments".into(),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            },
            RawNavItem {
                id: 3,
                label: "Digital".into(),
                url: "/pages/ownership".into(),
                children: vec![
                    RawNavItem {
                        id: 31,
                        label: "Boosters".into(),
                        url: "/pages/boosters".into(),
                        ..Default::default()
                    },
                    RawNavItem {
                        id: 32,
                        label: "Alt arts".into(),
                        url: "/pages/alt-arts".into(),
                        ..Default::default()
                    },
                ],
                ..Default::default()
            },
            RawNavItem {
                id: 4,
                label: "News".into(),
                url: "/pages/news".into(),
                ..Default::default()
            },
        ];

        let out = policy.filter_nav_items(&items, &|u, _, _| u.to_string());
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].id, 2);
        let ch = out[0].children.as_ref().unwrap();
        assert_eq!(ch.len(), 2);
        assert_eq!(ch[1].id, 22);
        assert_eq!(out[1].id, 4);
    }

    #[test]
    fn sanitize_html_links_unwraps_blocked_anchors() {
        let reg = FeatureRegistry::embedded_default();
        let policy = reg.from_snapshot(&["events".into()], &[], false, "", "");
        let html = r#"See <a href="/pages/events?tab=1" class="btn">Events</a> and <a href="/pages/news">News</a>."#;
        assert_eq!(
            policy.sanitize_html_links(html),
            r#"See Events and <a href="/pages/news">News</a>."#
        );
    }
}
