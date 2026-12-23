//! Design-system icon resolution and inline SVG rendering mirroring `dsResolveIcon()` and
//! `ac_icon()` in `design-system/php/ui.php`.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde::Deserialize;

use crate::error::ContentHtmlError;
use crate::html_util::escape_html_strict;

const BUILTIN_INLINE_ICONS_JSON: &str = include_str!("icons/inline-icons.json");

static FA_KIT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)(?:^|\s)(?:fak|fa-kit)(?:\s|$)").expect("valid regex"));
static FA_MODIFIERS_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(?:fa|fas|far|fab|fa-(?:solid|regular|brands|light|thin|duotone|sharp|fw|xs|sm|lg|[0-9]+x|beat|beat-fade|bounce|fade|flip|flip-horizontal|flip-vertical|flip-both|shake|rotate-(?:90|180|270|by)|inverse|border|pull-left|pull-right|stack|stack-1x|stack-2x|ul|li))$",
    )
    .expect("valid regex")
});
static SPRITE_SYMBOL_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?s)<symbol\b[^>]*\bid="([^"]+)"[^>]*>(.*?)</symbol>"#).expect("valid regex")
});

#[derive(Debug, Deserialize)]
struct InlineIconsFile {
    icons: HashMap<String, String>,
    #[serde(default)]
    brands: HashSet<String>,
    #[serde(default, rename = "faMap")]
    fa_map: HashMap<String, String>,
}

/// Registry of inline SVG icons (Lucide + Simple Icons brands) and legacy Font Awesome mappings.
#[derive(Debug, Clone)]
pub struct IconRegistry {
    icons: HashMap<String, String>,
    fa_map: HashMap<String, String>,
}

static BUILTIN_REGISTRY: LazyLock<IconRegistry> = LazyLock::new(|| {
    IconRegistry::from_inline_json(BUILTIN_INLINE_ICONS_JSON)
        .expect("embedded inline-icons.json must be valid")
});

impl Default for IconRegistry {
    fn default() -> Self {
        BUILTIN_REGISTRY.clone()
    }
}

impl IconRegistry {
    /// Return a reference to the built-in icon registry (embedded site icons + full FA map).
    pub fn builtin() -> &'static Self {
        &BUILTIN_REGISTRY
    }

    /// Construct an empty registry.
    pub fn empty() -> Self {
        Self {
            icons: HashMap::new(),
            fa_map: HashMap::new(),
        }
    }

    /// Parse a `design-system/icons/inline-icons.json` payload.
    pub fn from_inline_json(json: &str) -> Result<Self, ContentHtmlError> {
        let parsed: InlineIconsFile = serde_json::from_str(json)?;
        let mut icons = HashMap::with_capacity(parsed.icons.len());
        for (name, markup) in parsed.icons {
            let inner = if parsed.brands.contains(&name) && !markup.contains("fill=\"currentColor\"")
            {
                format!(r#"<g fill="currentColor" stroke="none">{markup}</g>"#)
            } else {
                markup
            };
            icons.insert(name, inner);
        }
        Ok(Self {
            icons,
            fa_map: parsed.fa_map,
        })
    }

    /// Load icons from a `design-system/icons/` directory (`sprite.svg` + `fa-map.json`, falling
    /// back to `inline-icons.json` when `sprite.svg` is absent).
    pub fn from_design_system_icons_dir(dir: impl AsRef<Path>) -> Result<Self, ContentHtmlError> {
        let dir = dir.as_ref();
        let mut reg = Self::default();

        let sprite_path = dir.join("sprite.svg");
        if sprite_path.is_file() {
            let svg = fs::read_to_string(&sprite_path)?;
            reg.load_sprite_svg(&svg);
        } else {
            let inline_path = dir.join("inline-icons.json");
            if inline_path.is_file() {
                let raw = fs::read_to_string(&inline_path)?;
                reg = Self::from_inline_json(&raw)?;
            }
        }

        let fa_map_path = dir.join("fa-map.json");
        if fa_map_path.is_file() {
            let raw = fs::read_to_string(&fa_map_path)?;
            reg.load_fa_map_json(&raw)?;
        }

        Ok(reg)
    }

    /// Merge `<symbol id="...">...</symbol>` entries from `design-system/icons/sprite.svg`.
    pub fn load_sprite_svg(&mut self, sprite_svg: &str) {
        for caps in SPRITE_SYMBOL_RE.captures_iter(sprite_svg) {
            self.icons.insert(caps[1].to_string(), caps[2].to_string());
        }
    }

    /// Merge Font Awesome name mappings from `design-system/icons/fa-map.json`.
    pub fn load_fa_map_json(&mut self, json: &str) -> Result<(), ContentHtmlError> {
        let map: HashMap<String, String> = serde_json::from_str(json)?;
        for (k, v) in map {
            if k == "$comment" {
                continue;
            }
            self.fa_map.insert(k, v);
        }
        Ok(())
    }

    /// Register or override a single icon's inner SVG markup.
    pub fn register_icon(&mut self, name: impl Into<String>, inner_svg: impl Into<String>) {
        self.icons.insert(name.into(), inner_svg.into());
    }

    /// Register or override a Font Awesome name mapping (without the leading `fa-`).
    pub fn register_fa_alias(&mut self, fa_name: impl Into<String>, icon_name: impl Into<String>) {
        self.fa_map.insert(fa_name.into(), icon_name.into());
    }

    /// Resolve a Lucide name, brand name, or Font Awesome class list into `(icon_name, extra_classes)`.
    ///
    /// Mirrors `dsResolveIcon()` in `design-system/php/ui.php`.
    pub fn resolve<'a>(&'a self, reference: &str) -> Option<(&'a str, Vec<String>)> {
        let trimmed = reference.trim();
        if trimmed.is_empty() {
            return None;
        }
        if !trimmed.contains(' ') && !trimmed.starts_with("fa-") {
            return self
                .icons
                .get_key_value(trimmed)
                .map(|(k, _)| (k.as_str(), Vec::new()));
        }

        let mut resolved: Option<&'a str> = None;
        let mut extra_classes = Vec::new();
        for cls in trimmed.split_whitespace() {
            if cls.eq_ignore_ascii_case("fa-spin") || cls.eq_ignore_ascii_case("fa-pulse") {
                extra_classes.push("ac-icon--spin".to_string());
                continue;
            }
            if FA_MODIFIERS_RE.is_match(cls) {
                continue;
            }
            if let Some(fa) = cls.strip_prefix("fa-") {
                if resolved.is_none() {
                    let candidate = self.fa_map.get(fa).map(String::as_str).unwrap_or(fa);
                    if let Some((k, _)) = self.icons.get_key_value(candidate) {
                        resolved = Some(k.as_str());
                        continue;
                    }
                }
                continue;
            }
            extra_classes.push(cls.to_string());
        }

        resolved.map(|name| (name, extra_classes))
    }

    /// Render an inline SVG icon (or Altered glyph `<i>` for `fak`/`fa-kit`).
    ///
    /// Unknown icon references return an empty string and never echo untrusted input.
    /// Mirrors `ac_icon()` in `design-system/php/ui.php`.
    pub fn render(&self, reference: &str, extra_class: &str, label: Option<&str>) -> String {
        let has_label = label.is_some_and(|l| !l.is_empty());

        if FA_KIT_RE.is_match(reference) {
            let a11y = match label {
                Some(l) if !l.is_empty() => {
                    format!(r#" role="img" aria-label="{}""#, escape_html_strict(l))
                }
                _ => r#" aria-hidden="true""#.to_string(),
            };
            let combined = format!("{reference} {extra_class}");
            return format!(
                r#"<i class="{}"{}></i>"#,
                escape_html_strict(combined.trim()),
                a11y
            );
        }

        let Some((name, extra)) = self.resolve(reference) else {
            return String::new();
        };
        let Some(inner) = self.icons.get(name) else {
            return String::new();
        };

        let mut classes = String::from("ac-icon");
        for cls in &extra {
            if !cls.is_empty() {
                classes.push(' ');
                classes.push_str(cls);
            }
        }
        let extra_class = extra_class.trim();
        if !extra_class.is_empty() {
            classes.push(' ');
            classes.push_str(extra_class);
        }

        let a11y = if has_label {
            format!(
                r#" role="img" aria-label="{}""#,
                escape_html_strict(label.unwrap_or_default())
            )
        } else {
            r#" aria-hidden="true" focusable="false""#.to_string()
        };

        format!(
            r#"<svg class="{}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"{}>{}</svg>"#,
            escape_html_strict(classes.trim()),
            a11y,
            inner
        )
    }
}

/// Render an icon using the built-in [`IconRegistry`].
pub fn render_icon(reference: &str, extra_class: &str, label: Option<&str>) -> String {
    IconRegistry::builtin().render(reference, extra_class, label)
}
