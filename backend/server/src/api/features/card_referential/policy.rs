use std::sync::OnceLock;

use axum::http::Method;
use regex::Regex;
use serde_json::Value;

use crate::auth::rbac::{AdminAccess, UserGroup};

pub const HISTORY_READ_SECTIONS: &[&str] = &[
    "cardref-history",
    "cardref-cards",
    "cardref-effects",
    "cardref-catalog",
    "cardref-releases",
    "cardref-lore",
    "cardref-rulings",
    "cardref-formats",
    "cardref-banlists",
];

pub const DOMAIN_TO_SECTION: &[(&str, &str)] = &[
    ("cards", "cardref-cards"),
    ("effects", "cardref-effects"),
    ("catalog", "cardref-catalog"),
    ("lore", "cardref-lore"),
    ("rulings", "cardref-rulings"),
    ("banlists", "cardref-banlists"),
    ("formats", "cardref-formats"),
];

#[derive(Debug, Clone)]
pub struct CardRefRouteRule {
    pub section: &'static str,
    pub any_of_sections: Option<&'static [&'static str]>,
    pub write: bool,
    /// Deleting a card or a catalog entry also takes the group's delete right.
    pub needs_delete: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActorCapabilities {
    pub readable: Vec<&'static str>,
    pub editable: Vec<&'static str>,
    pub can_publish_cards: bool,
}

pub fn is_valid_print_ref(r: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Za-z0-9_-]{3,80}\z").expect("valid print ref regex"))
        .is_match(r)
}

pub fn is_valid_set_ref(r: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[A-Z][A-Z0-9]{1,23}\z").expect("valid set ref regex"))
        .is_match(r)
}

pub fn is_valid_change_id(id: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^[1-9]\d{0,18}\z").expect("valid change id regex"))
        .is_match(id)
}

pub fn is_valid_uuid(id: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(
            r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z",
        )
        .expect("valid uuid regex")
    })
    .is_match(id)
}

pub fn is_frontier_activate_path(method: &Method, path: &str) -> bool {
    static RE: OnceLock<Regex> = OnceLock::new();
    *method == Method::POST
        && RE
            .get_or_init(|| {
                Regex::new(r"^/api/admin/formats/frontier/seasons/[A-Za-z0-9_-]{1,40}/activate\z")
                    .expect("valid frontier activate regex")
            })
            .is_match(path)
}

pub fn is_valid_uniques_format_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Evaluate the actor's readable & editable CardApi business domains plus `canPublishCards`
/// (`crProxyEvaluateActorCapabilities`).
pub fn evaluate_actor_capabilities(admin: &AdminAccess) -> ActorCapabilities {
    let all_domains: Vec<&'static str> = DOMAIN_TO_SECTION.iter().map(|(d, _)| *d).collect();
    if admin.is_super_admin && !admin.is_previewing {
        return ActorCapabilities {
            readable: all_domains.clone(),
            editable: all_domains,
            can_publish_cards: true,
        };
    }
    let Some(ref g) = admin.effective_group else {
        return ActorCapabilities {
            readable: Vec::new(),
            editable: Vec::new(),
            can_publish_cards: false,
        };
    };
    if !g.can_access_admin {
        return ActorCapabilities {
            readable: Vec::new(),
            editable: Vec::new(),
            can_publish_cards: false,
        };
    }
    let has_full_history = g
        .sections
        .iter()
        .any(|s| s == "cardref-history" || s == "cardref-releases");
    let mut readable = Vec::new();
    let mut editable = Vec::new();
    for &(domain, section) in DOMAIN_TO_SECTION {
        let has_sec = g.sections.iter().any(|s| s == section);
        if has_sec || has_full_history || g.can_readonly_all {
            readable.push(domain);
        }
        if g.can_edit && has_sec {
            editable.push(domain);
        }
    }
    let can_publish_cards =
        g.can_edit && g.can_publish && g.sections.iter().any(|s| s == "cardref-cards");
    ActorCapabilities {
        readable,
        editable,
        can_publish_cards,
    }
}

/// Format `X-Actor-*` capability headers — ALWAYS emits `'none'` sentinel when empty so
/// CardApi never treats a missing/empty header as unrestricted!
pub fn format_capability_headers(
    caps: &ActorCapabilities,
    include_editable: bool,
) -> Vec<(&'static str, String)> {
    let readable = if caps.readable.is_empty() {
        "none".to_string()
    } else {
        caps.readable.join(",")
    };
    let mut out = vec![("X-Actor-Readable-Domains", readable)];
    if include_editable {
        let editable = if caps.editable.is_empty() {
            "none".to_string()
        } else {
            caps.editable.join(",")
        };
        out.push(("X-Actor-Editable-Domains", editable));
        out.push((
            "X-Actor-Can-Publish-Cards",
            if caps.can_publish_cards {
                "true"
            } else {
                "false"
            }
            .to_string(),
        ));
    }
    out
}

pub fn evaluate_write_perm(
    group: Option<&UserGroup>,
    is_true_super: bool,
    section: &str,
    publish: bool,
) -> bool {
    if is_true_super {
        return true;
    }
    let Some(g) = group else {
        return false;
    };
    if !g.can_access_admin || !g.can_edit || section.is_empty() {
        return false;
    }
    if !g.sections.iter().any(|s| s == section) {
        return false;
    }
    if publish { g.can_publish } else { true }
}

/// Why this admin may not call this write route, if so.
pub fn write_denial(rule: &CardRefRouteRule, admin: &AdminAccess) -> Option<&'static str> {
    if !admin.can_edit(rule.section) {
        return Some("You do not have permission to edit this section.");
    }
    if rule.needs_delete && !admin.can_delete(rule.section) {
        return Some("You do not have permission to delete in this section.");
    }
    None
}

pub fn can_edit_any_domain(admin: &AdminAccess) -> bool {
    if admin.is_super_admin && !admin.is_previewing {
        return true;
    }
    let Some(ref g) = admin.effective_group else {
        return false;
    };
    if !g.can_access_admin || !g.can_edit {
        return false;
    }
    g.sections
        .iter()
        .any(|sec| DOMAIN_TO_SECTION.iter().any(|(_, s)| *s == sec))
}

/// Exact port of `crProxyMatchRoute()` covering all 26 GET read routes and 31 write routes.
pub fn match_cardapi_route(method: &Method, path: &str) -> Option<CardRefRouteRule> {
    if path.is_empty() || !path.starts_with('/') || path.contains("..") || path.contains('\0') {
        return None;
    }

    if *method == Method::GET {
        struct ReadPattern {
            re: Regex,
            section: &'static str,
            any_of: Option<&'static [&'static str]>,
        }
        static READS: OnceLock<Vec<ReadPattern>> = OnceLock::new();
        let reads = READS.get_or_init(|| {
            const ALL_10: &[&str] = &[
                "cardref-cards", "cardref-effects", "cardref-catalog", "cardref-lore",
                "cardref-rulings", "cardref-history", "cardref-releases", "cardref-index",
                "cardref-formats", "cardref-banlists",
            ];
            const ARTISTS_SECS: &[&str] = &["cardref-cards", "cardref-effects", "cardref-catalog", "cardref-history"];
            const FAMILIES_SECS: &[&str] = &["cardref-cards", "cardref-lore", "cardref-rulings", "cardref-history"];
            const FAMILY_ID_SECS: &[&str] = &["cardref-cards", "cardref-lore", "cardref-rulings", "cardref-history", "cardref-releases"];
            const CARD_REF_SECS: &[&str] = &["cardref-cards", "cardref-history", "cardref-releases"];
            const STALE_SECS: &[&str] = &["cardref-cards", "cardref-releases"];
            const EFFECTS_SECS: &[&str] = &["cardref-cards", "cardref-effects"];
            const FORMATS_SECS: &[&str] = &["cardref-formats", "cardref-banlists"];
            const RELEASES_SECS: &[&str] = &["cardref-cards", "cardref-history", "cardref-releases", "cardref-index"];
            const INDEX_SECS: &[&str] = &["cardref-cards", "cardref-index", "cardref-releases"];
            const INDEX_ID_SECS: &[&str] = &["cardref-cards", "cardref-index"];

            let specs: &[(&str, &'static str, Option<&'static [&'static str]>)] = &[
                (r"^/api/referentials\z", "cardref-cards", Some(ALL_10)),
                (r"^/api/artists\z", "cardref-cards", Some(ARTISTS_SECS)),
                (r"^/api/families\z", "cardref-cards", Some(FAMILIES_SECS)),
                (r"^/api/families/\d+\z", "cardref-cards", Some(FAMILY_ID_SECS)),
                (r"^/api/cards/[A-Za-z0-9_-]{3,80}\z", "cardref-cards", Some(CARD_REF_SECS)),
                (r"^/api/admin/sets/[A-Z][A-Z0-9]{1,23}/next-number\z", "cardref-cards", None),
                (r"^/api/admin/prints/stale\z", "cardref-cards", Some(STALE_SECS)),
                (r"^/api/admin/effect-fragments\z", "cardref-effects", Some(EFFECTS_SECS)),
                (r"^/api/admin/effect-fragments/-?\d+/usage\z", "cardref-effects", Some(EFFECTS_SECS)),
                (r"^/api/admin/lore\z", "cardref-lore", None),
                (r"^/api/admin/lore/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-lore", None),
                (r"^/api/admin/rulings\z", "cardref-rulings", None),
                (r"^/api/admin/rulings/scope-choices\z", "cardref-rulings", None),
                (r"^/api/admin/rulings/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-rulings", None),
                (r"^/api/formats\z", "cardref-formats", Some(FORMATS_SECS)),
                (r"^/api/admin/allowlists\z", "cardref-formats", None),
                (r"^/api/admin/deckfmt/plan\z", "cardref-formats", None),
                (r"^/api/admin/formats/publication\z", "cardref-formats", Some(FORMATS_SECS)),
                (r"^/api/admin/deckfmt/publication\z", "cardref-formats", None),
                (r"^/api/admin/formats/banlist-entries\z", "cardref-banlists", None),
                (r"^/api/admin/history\z", "cardref-history", Some(HISTORY_READ_SECTIONS)),
                (r"^/api/admin/history/changes/[1-9]\d{0,18}\z", "cardref-history", Some(HISTORY_READ_SECTIONS)),
                (r"^/api/admin/history/batches/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-history", Some(HISTORY_READ_SECTIONS)),
                (r"^/api/admin/releases\z", "cardref-cards", Some(RELEASES_SECS)),
                (r"^/api/admin/search-index\z", "cardref-cards", Some(INDEX_SECS)),
                (r"^/api/admin/search-index/\d+\z", "cardref-cards", Some(INDEX_ID_SECS)),
            ];
            specs
                .iter()
                .map(|&(pat, sec, any_of)| ReadPattern {
                    re: Regex::new(pat).expect("valid cardref read regex"),
                    section: sec,
                    any_of,
                })
                .collect()
        });

        for r in reads {
            if r.re.is_match(path) {
                return Some(CardRefRouteRule {
                    section: r.section,
                    any_of_sections: r.any_of,
                    write: false,
                    needs_delete: false,
                });
            }
        }
        return None;
    }

    struct WritePattern {
        method: Method,
        re: Regex,
        section: &'static str,
    }
    static WRITES: OnceLock<Vec<WritePattern>> = OnceLock::new();
    let writes = WRITES.get_or_init(|| {
        let specs: &[(Method, &str, &'static str)] = &[
            (Method::POST, r"^/api/admin/families\z", "cardref-cards"),
            (Method::PATCH, r"^/api/admin/families/\d+\z", "cardref-cards"),
            (Method::POST, r"^/api/admin/families/\d+/variants\z", "cardref-cards"),
            (Method::PUT, r"^/api/admin/families/\d+/variants/[A-Za-z0-9]+\z", "cardref-cards"),
            (Method::POST, r"^/api/admin/prints\z", "cardref-cards"),
            (Method::PATCH, r"^/api/admin/prints/[A-Za-z0-9_-]{3,80}\z", "cardref-cards"),
            (Method::DELETE, r"^/api/admin/prints/[A-Za-z0-9_-]{3,80}\z", "cardref-cards"),
            (Method::DELETE, r"^/api/admin/families/\d+\z", "cardref-cards"),
            (Method::PATCH, r"^/api/admin/effect-fragments/-?\d+\z", "cardref-effects"),
            (Method::POST, r"^/api/admin/organizations\z", "cardref-catalog"),
            (Method::PATCH, r"^/api/admin/organizations/[A-Za-z0-9_]+\z", "cardref-catalog"),
            (Method::POST, r"^/api/admin/sets\z", "cardref-catalog"),
            (Method::PATCH, r"^/api/admin/sets/[A-Z][A-Z0-9]{1,23}\z", "cardref-catalog"),
            (Method::POST, r"^/api/admin/artists\z", "cardref-catalog"),
            (Method::PATCH, r"^/api/admin/artists/\d+\z", "cardref-catalog"),
            (Method::DELETE, r"^/api/admin/organizations/[A-Za-z0-9_]+\z", "cardref-catalog"),
            (Method::DELETE, r"^/api/admin/sets/[A-Z][A-Z0-9]{1,23}\z", "cardref-catalog"),
            (Method::DELETE, r"^/api/admin/artists/\d+\z", "cardref-catalog"),
            (Method::POST, r"^/api/admin/lore\z", "cardref-lore"),
            (Method::PUT, r"^/api/admin/lore/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-lore"),
            (Method::DELETE, r"^/api/admin/lore/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-lore"),
            (Method::POST, r"^/api/admin/rulings\z", "cardref-rulings"),
            (Method::PUT, r"^/api/admin/rulings/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-rulings"),
            (Method::DELETE, r"^/api/admin/rulings/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\z", "cardref-rulings"),
            (Method::POST, r"^/api/admin/formats/publish\z", "cardref-formats"),
            (Method::POST, r"^/api/admin/deckfmt/publish\z", "cardref-formats"),
            (Method::POST, r"^/api/admin/formats/[A-Za-z0-9_-]{1,40}/seasons/[A-Za-z0-9_-]{1,40}/activate\z", "cardref-formats"),
            (Method::POST, r"^/api/admin/banlist-groups/[A-Za-z0-9_-]{1,40}/banlist\z", "cardref-banlists"),
            (Method::POST, r"^/api/admin/formats/[A-Za-z0-9_-]{1,40}/banlist\z", "cardref-banlists"),
            (Method::POST, r"^/api/admin/releases\z", "cardref-releases"),
            (Method::POST, r"^/api/admin/search-index\z", "cardref-index"),
        ];
        specs
            .iter()
            .map(|(m, pat, sec)| WritePattern {
                method: m.clone(),
                re: Regex::new(pat).expect("valid cardref write regex"),
                section: sec,
            })
            .collect()
    });

    for w in writes {
        if w.method == *method && w.re.is_match(path) {
            return Some(CardRefRouteRule {
                section: w.section,
                any_of_sections: None,
                write: true,
                needs_delete: w.method == Method::DELETE
                    && matches!(w.section, "cardref-cards" | "cardref-catalog"),
            });
        }
    }
    None
}

/// Recursively detect `isPublic = true` (case-insensitive key) at any nesting depth.
pub fn payload_requests_publish(val: &Value) -> bool {
    match val {
        Value::Object(map) => map.iter().any(|(k, v)| {
            (k.eq_ignore_ascii_case("ispublic") && v.as_bool() == Some(true))
                || payload_requests_publish(v)
        }),
        Value::Array(arr) => arr.iter().any(payload_requests_publish),
        _ => false,
    }
}

/// Recursively detect any non-null `isPublic` (true OR false, case-insensitive) at any nesting depth.
pub fn payload_touches_public_flag(val: &Value) -> bool {
    match val {
        Value::Object(map) => map.iter().any(|(k, v)| {
            (k.eq_ignore_ascii_case("ispublic") && !v.is_null()) || payload_touches_public_flag(v)
        }),
        Value::Array(arr) => arr.iter().any(payload_touches_public_flag),
        _ => false,
    }
}

pub fn write_requires_publish(
    method: &Method,
    path: &str,
    req_pub: bool,
    touches_pub: bool,
) -> bool {
    if req_pub {
        return true;
    }
    if !touches_pub {
        return false;
    }
    static PATCH_PRINT_RE: OnceLock<Regex> = OnceLock::new();
    *method == Method::PATCH
        && PATCH_PRINT_RE
            .get_or_init(|| {
                Regex::new(r"^/api/admin/prints/[A-Za-z0-9_-]{3,80}\z")
                    .expect("valid patch print regex")
            })
            .is_match(path)
}
