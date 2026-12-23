//! Dynamic shortcode catalog (`data/tinymce_shortcodes.json`) and extensible registry.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::Path;
use std::sync::{Arc, LazyLock};

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::ContentHtmlError;
use crate::html_util::{decode_html_entities, escape_html};
use crate::shortcodes::{
    ShortcodeContext, is_safe_shortcode_url, parse_shortcode_attrs, render_builtin_shortcodes,
};

static TAG_NAME_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[a-z][a-z0-9_-]*$").expect("valid regex"));
static TEMPLATE_PLACEHOLDER_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}").expect("valid regex"));

const BUILTIN_TAGS: &[&str] = &[
    "btn",
    "card",
    "section-title",
    "altered-card",
    "altered-card-unique",
];

/// Top-level JSON structure of `data/tinymce_shortcodes.json`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ShortcodeCatalog {
    pub shortcodes: Vec<ShortcodeDefinition>,
}

/// Metadata (and optional HTML template) for a single TinyMCE shortcode.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShortcodeDefinition {
    pub tag: String,
    #[serde(default)]
    pub button_id: String,
    pub label: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub mce_icon: String,
    #[serde(default)]
    pub params: Vec<ShortcodeParam>,
    /// Optional HTML expansion template for custom JSON-defined shortcodes.
    ///
    /// Supports `{{param}}` HTML-escaped placeholders (applying parameter `default` values when
    /// omitted). Parameters named `url` or `href` are automatically checked with
    /// [`is_safe_shortcode_url`] and `FeatureLinkPolicy::is_url_blocked`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template: Option<String>,
}

/// Parameter descriptor inside a [`ShortcodeDefinition`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ShortcodeParam {
    pub name: String,
    #[serde(rename = "type")]
    pub param_type: String,
    pub label: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub default: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<Vec<ShortcodeSelectItem>>,
}

/// Option item for a `selectbox` shortcode parameter.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShortcodeSelectItem {
    pub value: String,
    pub text: String,
}

/// Parsed invocation passed to programmatic custom shortcode handlers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShortcodeInvocation<'a> {
    /// Matched shortcode tag name (lowercased).
    pub tag: &'a str,
    /// Raw matched slice including brackets (e.g. `[badge label="New"]`).
    pub raw: &'a str,
    /// Parsed attributes with HTML entities decoded.
    pub attrs: BTreeMap<String, String>,
}

/// Programmatic shortcode handler callback.
///
/// Return `Some(html)` to replace the shortcode, or `None` to leave the original raw `[tag ...]`
/// unchanged (matching built-in shortcode behavior on missing/invalid arguments).
pub type ShortcodeHandler =
    Arc<dyn Fn(&ShortcodeInvocation<'_>, &ShortcodeContext<'_>) -> Option<String> + Send + Sync>;

/// Validate and normalize a [`ShortcodeDefinition`] according to `admin/shortcode-edit.php`.
pub fn validate_shortcode_definition(
    def: &mut ShortcodeDefinition,
) -> Result<(), ContentHtmlError> {
    def.tag = def.tag.trim().to_string();
    def.label = def.label.trim().to_string();
    def.button_id = def.button_id.trim().to_string();
    def.description = def.description.trim().to_string();
    def.mce_icon = def.mce_icon.trim().to_string();

    if !TAG_NAME_RE.is_match(&def.tag) {
        return Err(ContentHtmlError::InvalidShortcodeDefinition(format!(
            "tag '{}' must match ^[a-z][a-z0-9_-]*$",
            def.tag
        )));
    }
    if def.label.is_empty() {
        return Err(ContentHtmlError::InvalidShortcodeDefinition(format!(
            "shortcode '{}' requires a non-empty label",
            def.tag
        )));
    }
    if def.button_id.is_empty() {
        def.button_id = format!("altered_{}", def.tag);
    }
    Ok(())
}

/// Extensible shortcode registry combining the 5 built-in AlteredCore shortcodes with dynamic
/// JSON catalog definitions (`tinymce_shortcodes.json`) and programmatic Rust handlers.
#[derive(Clone)]
pub struct ShortcodeRegistry {
    definitions: Vec<ShortcodeDefinition>,
    custom_handlers: HashMap<String, ShortcodeHandler>,
    custom_order: Vec<String>,
}

impl std::fmt::Debug for ShortcodeRegistry {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ShortcodeRegistry")
            .field("definitions", &self.definitions)
            .field("custom_order", &self.custom_order)
            .finish()
    }
}

impl Default for ShortcodeRegistry {
    fn default() -> Self {
        Self::with_builtins()
    }
}

impl ShortcodeRegistry {
    /// Create a registry with the 5 built-in shortcodes active (`[btn]`, `[card]`,
    /// `[section-title]`, `[altered-card]`, `[altered-card-unique]`).
    pub fn with_builtins() -> Self {
        Self {
            definitions: Vec::new(),
            custom_handlers: HashMap::new(),
            custom_order: Vec::new(),
        }
    }

    /// Create a registry populated from a `tinymce_shortcodes.json` string.
    pub fn from_json_str(json: &str) -> Result<Self, ContentHtmlError> {
        let mut reg = Self::with_builtins();
        reg.load_json_str(json)?;
        Ok(reg)
    }

    /// Create a registry populated from a `tinymce_shortcodes.json` file on disk.
    pub fn from_json_file(path: impl AsRef<Path>) -> Result<Self, ContentHtmlError> {
        let raw = fs::read_to_string(path)?;
        Self::from_json_str(&raw)
    }

    /// Parse and merge shortcode definitions from a `tinymce_shortcodes.json` string.
    pub fn load_json_str(&mut self, json: &str) -> Result<(), ContentHtmlError> {
        let catalog: ShortcodeCatalog = serde_json::from_str(json)?;
        for def in catalog.shortcodes {
            self.register_definition(def)?;
        }
        Ok(())
    }

    /// Parse and merge shortcode definitions from a `tinymce_shortcodes.json` file on disk.
    pub fn load_json_file(&mut self, path: impl AsRef<Path>) -> Result<(), ContentHtmlError> {
        let raw = fs::read_to_string(path)?;
        self.load_json_str(&raw)
    }

    /// Register or update a [`ShortcodeDefinition`].
    ///
    /// If the definition is not a built-in tag and provides a `template`, it is automatically
    /// wired for runtime expansion unless a programmatic handler is registered for that tag.
    pub fn register_definition(
        &mut self,
        mut def: ShortcodeDefinition,
    ) -> Result<(), ContentHtmlError> {
        validate_shortcode_definition(&mut def)?;
        if let Some(existing) = self.definitions.iter_mut().find(|d| d.tag == def.tag) {
            *existing = def.clone();
        } else {
            self.definitions.push(def.clone());
        }

        if !BUILTIN_TAGS.contains(&def.tag.as_str())
            && def.template.is_some()
            && !self.custom_handlers.contains_key(&def.tag)
        {
            let tag = def.tag.clone();
            let handler = make_template_handler(def);
            self.insert_handler(tag, handler);
        }
        Ok(())
    }

    /// Register a programmatic handler for a custom shortcode tag (e.g. `"callout"`, `"badge"`).
    pub fn register_handler<F>(
        &mut self,
        tag: impl Into<String>,
        handler: F,
    ) -> Result<(), ContentHtmlError>
    where
        F: Fn(&ShortcodeInvocation<'_>, &ShortcodeContext<'_>) -> Option<String>
            + Send
            + Sync
            + 'static,
    {
        let tag = tag.into().trim().to_string();
        if !TAG_NAME_RE.is_match(&tag) {
            return Err(ContentHtmlError::InvalidShortcodeDefinition(format!(
                "tag '{tag}' must match ^[a-z][a-z0-9_-]*$"
            )));
        }
        self.insert_handler(tag, Arc::new(handler));
        Ok(())
    }

    fn insert_handler(&mut self, tag: String, handler: ShortcodeHandler) {
        if !self.custom_handlers.contains_key(&tag) {
            self.custom_order.push(tag.clone());
        }
        self.custom_handlers.insert(tag, handler);
    }

    /// Return all catalog definitions loaded into this registry (suitable for serving TinyMCE UI).
    pub fn definitions(&self) -> &[ShortcodeDefinition] {
        &self.definitions
    }

    /// Serialize the catalog back to pretty JSON matching `data/tinymce_shortcodes.json`.
    pub fn to_json_pretty(&self) -> Result<String, ContentHtmlError> {
        let catalog = ShortcodeCatalog {
            shortcodes: self.definitions.clone(),
        };
        Ok(serde_json::to_string_pretty(&catalog)?)
    }

    /// Expand all built-in shortcodes, then all registered custom shortcodes, and finally apply
    /// [`FeatureLinkPolicy`](crate::shortcodes::FeatureLinkPolicy) HTML link stripping.
    pub fn render(&self, html: &str, ctx: &ShortcodeContext<'_>) -> String {
        let mut out = render_builtin_shortcodes(html, ctx);

        for tag in &self.custom_order {
            if let Some(handler) = self.custom_handlers.get(tag) {
                out = expand_custom_tag(&out, tag, handler.as_ref(), ctx);
            }
        }

        if let Some(policy) = ctx.policy {
            out = crate::shortcodes::policy::sanitize_html_links(&out, policy);
        }

        out
    }
}

fn expand_custom_tag(
    html: &str,
    tag: &str,
    handler: &(dyn Fn(&ShortcodeInvocation<'_>, &ShortcodeContext<'_>) -> Option<String> + Send + Sync),
    ctx: &ShortcodeContext<'_>,
) -> String {
    let escaped = regex::escape(tag);
    // Match `[tag]` or `[tag attr="val" ...]` case-insensitively.
    let pattern = format!(r"(?i)\[{escaped}(?:\s+([^\]]*))?\]");
    let Ok(re) = Regex::new(&pattern) else {
        return html.to_string();
    };
    re.replace_all(html, |caps: &regex::Captures<'_>| {
        let raw = &caps[0];
        let attr_str = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let attrs = parse_shortcode_attrs(attr_str);
        let inv = ShortcodeInvocation {
            tag,
            raw,
            attrs,
        };
        handler(&inv, ctx).unwrap_or_else(|| raw.to_string())
    })
    .into_owned()
}

fn make_template_handler(def: ShortcodeDefinition) -> ShortcodeHandler {
    let template = def.template.unwrap_or_default();
    let params = def.params;

    Arc::new(move |inv, ctx| {
        let mut values: BTreeMap<String, String> = BTreeMap::new();

        // Populate defaults from parameter definitions.
        for p in &params {
            let def_str = match &p.default {
                Value::String(s) => s.clone(),
                Value::Bool(b) => {
                    if *b {
                        "1".to_string()
                    } else {
                        String::new()
                    }
                }
                Value::Number(n) => n.to_string(),
                _ => String::new(),
            };
            values.insert(p.name.clone(), def_str);
        }

        // Overlay explicitly passed attributes.
        for (k, v) in &inv.attrs {
            values.insert(k.clone(), decode_html_entities(v));
        }

        // Enforce required parameters.
        for p in &params {
            if p.required
                && values
                    .get(&p.name)
                    .is_none_or(|v| v.trim().is_empty())
            {
                return None;
            }
        }

        // Validate URL-like parameters (`url`, `href`) against safe URI allowlist & FeaturePolicy.
        for url_key in ["url", "href"] {
            if let Some(u) = values.get(url_key)
                && !u.trim().is_empty()
            {
                let trimmed = u.trim();
                if !is_safe_shortcode_url(trimmed) {
                    return Some(String::new());
                }
                if ctx.policy.is_some_and(|p| p.is_url_blocked(trimmed)) {
                    return Some(String::new());
                }
            }
        }

        let rendered = TEMPLATE_PLACEHOLDER_RE
            .replace_all(&template, |caps: &regex::Captures<'_>| {
                let key = &caps[1];
                values
                    .get(key)
                    .map(|v| escape_html(v))
                    .unwrap_or_default()
            })
            .into_owned();
        Some(rendered)
    })
}
