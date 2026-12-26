//! Strict fail-closed SVG upload validator backed by `quick-xml`.
//!
//! Enforces:
//! - UTF-8 text without NUL bytes and bounded byte size (default 2 MiB)
//! - Single `<svg>` root element with a strict open/close tag stack and nesting depth limit
//! - Allowlist of safe SVG elements (blocking `<script>`, `<foreignObject>`, `<a>`, `<style>`,
//!   `<animate>`, `<set>`, `<iframe>`, etc.)
//! - Allowlist of safe SVG attributes and namespaces (blocking event handlers `on*`, arbitrary
//!   namespace prefixes, external `href`/`xlink:href`/`src`, and dangerous CSS/paint `url(...)`
//!   values)
//! - Rejection of DTD / `DOCTYPE` / `ENTITY` / `CDATA` / non-`<?xml?>` processing instructions
//! - Rejection of duplicate attributes and malformed XML / entity references

use std::collections::HashSet;
use std::sync::OnceLock;

use quick_xml::Reader;
use quick_xml::events::{BytesStart, Event};
use regex::Regex;

use crate::html_util::decode_html_entities;

/// Default maximum SVG upload size (2 MiB, matching PHP `UPLOAD_MAX_SIZE_SVG`).
pub const DEFAULT_MAX_SVG_BYTES: usize = 2 * 1024 * 1024;
/// Maximum allowed XML element nesting depth to guard against deeply nested DoS inputs.
const MAX_SVG_DEPTH: usize = 64;

/// Validate an SVG payload against the default 2 MiB cap.
pub fn validate_svg_upload(raw_bytes: &[u8]) -> bool {
    validate_svg_bytes(raw_bytes, DEFAULT_MAX_SVG_BYTES)
}

/// Validate an SVG payload against an explicit byte size cap.
pub fn validate_svg_bytes(raw_bytes: &[u8], max_bytes: usize) -> bool {
    if raw_bytes.is_empty() || raw_bytes.len() > max_bytes || raw_bytes.contains(&0) {
        return false;
    }
    let Ok(mut svg) = std::str::from_utf8(raw_bytes) else {
        return false;
    };
    if let Some(stripped) = svg.strip_prefix('\u{FEFF}') {
        svg = stripped;
    }

    // Defense-in-depth rejection before streaming XML parse.
    static FORBIDDEN_DECL_RE: OnceLock<Regex> = OnceLock::new();
    if FORBIDDEN_DECL_RE
        .get_or_init(|| {
            Regex::new(r"(?i)<!\s*(?:doctype|entity|element|attlist|notation|\[cdata\[)").unwrap()
        })
        .is_match(svg)
    {
        return false;
    }

    let mut reader = Reader::from_str(svg);
    {
        let cfg = reader.config_mut();
        cfg.check_end_names = true;
        cfg.check_comments = true;
        cfg.expand_empty_elements = false;
    }

    let mut stack: Vec<String> = Vec::new();
    let mut root_seen = false;

    loop {
        match reader.read_event() {
            Ok(Event::Decl(decl)) => {
                // Only UTF-8 (or omitted encoding) is accepted since `raw_bytes` is already UTF-8.
                if let Some(Ok(enc)) = decl.encoding() {
                    let Ok(enc_str) = std::str::from_utf8(&enc) else {
                        return false;
                    };
                    if !enc_str.trim().eq_ignore_ascii_case("utf-8") {
                        return false;
                    }
                }
            }
            Ok(Event::Comment(_)) => {}
            Ok(Event::Start(e)) => {
                let Some(raw_name) = validate_open_element(&e, &mut root_seen, stack.is_empty())
                else {
                    return false;
                };
                if stack.len() >= MAX_SVG_DEPTH {
                    return false;
                }
                stack.push(raw_name);
            }
            Ok(Event::Empty(e)) => {
                if validate_open_element(&e, &mut root_seen, stack.is_empty()).is_none() {
                    return false;
                }
            }
            Ok(Event::End(e)) => {
                let end_name = e.name();
                let Ok(raw_end) = std::str::from_utf8(end_name.as_ref()) else {
                    return false;
                };
                let Some(expected) = stack.pop() else {
                    return false;
                };
                if expected != raw_end {
                    return false;
                }
                let Some(local_tag) = checked_tag_local_name(raw_end) else {
                    return false;
                };
                if !is_allowed_svg_tag(&local_tag) {
                    return false;
                }
            }
            Ok(Event::Text(t)) => {
                let Ok(raw_text) = std::str::from_utf8(t.as_ref()) else {
                    return false;
                };
                if stack.is_empty() && !raw_text.trim().is_empty() {
                    return false;
                }
                if t.unescape().is_err() || has_disallowed_entity_ref(raw_text) {
                    return false;
                }
            }
            Ok(Event::DocType(_) | Event::CData(_) | Event::PI(_)) => return false,
            Ok(Event::Eof) => break,
            Err(_) => return false,
        }
    }

    if !root_seen || !stack.is_empty() {
        return false;
    }

    let lower = svg.to_ascii_lowercase();
    !(lower.contains("<script") || lower.contains("javascript:") || lower.contains("vbscript:"))
}

fn has_disallowed_entity_ref(raw: &str) -> bool {
    let mut rest = raw;
    while let Some(pos) = rest.find('&') {
        let after_amp = &rest[pos + 1..];
        let Some(semi) = after_amp.find(';') else {
            return true;
        };
        let name = &after_amp[..semi];
        if !is_allowed_general_ref(name) {
            return true;
        }
        rest = &after_amp[semi + 1..];
    }
    false
}

fn is_allowed_general_ref(name: &str) -> bool {
    if matches!(name, "amp" | "lt" | "gt" | "quot" | "apos") {
        return true;
    }
    if let Some(hex) = name
        .strip_prefix("#x")
        .or_else(|| name.strip_prefix("#X"))
    {
        return !hex.is_empty()
            && u32::from_str_radix(hex, 16)
                .ok()
                .and_then(char::from_u32)
                .is_some();
    }
    if let Some(dec) = name.strip_prefix('#') {
        return !dec.is_empty()
            && dec
                .parse::<u32>()
                .ok()
                .and_then(char::from_u32)
                .is_some();
    }
    false
}

/// Validate tag prefix and return lowercase local tag name.
/// Only bare tags or `svg:<tag>` are accepted.
fn checked_tag_local_name(raw_tag: &str) -> Option<String> {
    if raw_tag.is_empty() {
        return None;
    }
    match raw_tag.split_once(':') {
        None => Some(raw_tag.to_ascii_lowercase()),
        Some(("svg", local)) if !local.is_empty() && !local.contains(':') => {
            Some(local.to_ascii_lowercase())
        }
        Some(_) => None,
    }
}

fn validate_open_element(
    elem: &BytesStart<'_>,
    root_seen: &mut bool,
    stack_empty: bool,
) -> Option<String> {
    let name = elem.name();
    let raw_tag = std::str::from_utf8(name.as_ref()).ok()?;
    let local_tag = checked_tag_local_name(raw_tag)?;

    if !*root_seen {
        if local_tag != "svg" {
            return None;
        }
        *root_seen = true;
    } else if stack_empty {
        // Only a single root element is permitted.
        return None;
    }

    if !is_allowed_svg_tag(&local_tag) {
        return None;
    }

    if !validate_svg_attributes(&local_tag, elem) {
        return None;
    }

    Some(raw_tag.to_string())
}

fn validate_svg_attributes(tag: &str, elem: &BytesStart<'_>) -> bool {
    static FRAGMENT_RE: OnceLock<Regex> = OnceLock::new();
    static RASTER_DATA_RE: OnceLock<Regex> = OnceLock::new();
    static CSS_DANGEROUS_RE: OnceLock<Regex> = OnceLock::new();
    static CSS_IMAGES_URL_FN_RE: OnceLock<Regex> = OnceLock::new();
    static CSS_URL_RE: OnceLock<Regex> = OnceLock::new();

    let frag_re =
        FRAGMENT_RE.get_or_init(|| Regex::new(r"^#[A-Za-z_][A-Za-z0-9_.:-]*$").unwrap());
    let raster_re = RASTER_DATA_RE.get_or_init(|| {
        Regex::new(r"(?i)^data:image/(?:png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\r\n\t ]+$")
            .unwrap()
    });
    let css_danger = CSS_DANGEROUS_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:javascript:|vbscript:|data:|expression\(|@import|behavior:|-moz-binding)")
            .unwrap()
    });
    let css_images_fn = CSS_IMAGES_URL_FN_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:^|[^a-z0-9_-])(?:-[a-z0-9]+-)?(?:image-set|image|cross-fade|src)\s*\(")
            .unwrap()
    });
    let css_url = CSS_URL_RE.get_or_init(|| Regex::new(r"(?i)url\s*\(([^)]*)(\)?)").unwrap());

    let mut seen_attrs: HashSet<String> = HashSet::new();
    for attr_res in elem.attributes() {
        let Ok(attr) = attr_res else {
            return false;
        };
        let Ok(raw_name) = std::str::from_utf8(attr.key.as_ref()) else {
            return false;
        };
        let name_lower = raw_name.to_ascii_lowercase();
        if name_lower.is_empty() || !seen_attrs.insert(name_lower.clone()) {
            return false;
        }

        let Ok(unescaped) = attr.unescape_value() else {
            return false;
        };
        // Decode any nested HTML entities so obfuscated schemes like `&#x6a;avascript:` are caught.
        let val = decode_html_entities(&unescaped);

        // Reject unknown namespace declarations.
        if name_lower == "xmlns" || name_lower.starts_with("xmlns:") {
            let trimmed_ns = val.trim();
            if !matches!(name_lower.as_str(), "xmlns" | "xmlns:xlink" | "xmlns:xml" | "xmlns:svg") {
                return false;
            }
            if !matches!(
                trimmed_ns,
                "" | "http://www.w3.org/2000/svg"
                    | "http://www.w3.org/1999/xlink"
                    | "http://www.w3.org/XML/1998/namespace"
            ) {
                return false;
            }
            continue;
        }

        // Only unprefixed attributes or `xlink:href` / `xml:{space,lang}` are allowed.
        let local_lower = match name_lower.split_once(':') {
            None => name_lower.as_str(),
            Some(("xlink", "href")) => "href",
            Some(("xml", "space" | "lang")) => {
                if name_lower == "xml:space" && !matches!(val.trim(), "default" | "preserve") {
                    return false;
                }
                continue;
            }
            Some(_) => return false,
        };

        // Explicitly block all event handler attributes (`on*`).
        if local_lower.starts_with("on") || !is_allowed_svg_attr(local_lower) {
            return false;
        }

        // URI-bearing attributes.
        if matches!(local_lower, "href" | "src") {
            let trimmed_v = val.trim();
            if trimmed_v.is_empty() {
                continue;
            }
            if frag_re.is_match(trimmed_v) {
                continue;
            }
            if tag == "image" && raster_re.is_match(trimmed_v) {
                continue;
            }
            return false;
        }

        if local_lower == "values" {
            let compact: String = val
                .chars()
                .filter(|c| !c.is_ascii_control() && !c.is_ascii_whitespace())
                .collect();
            if css_danger.is_match(&compact) {
                return false;
            }
        }

        // CSS / paint attributes.
        if matches!(
            local_lower,
            "style"
                | "fill"
                | "stroke"
                | "color"
                | "stop-color"
                | "flood-color"
                | "lighting-color"
                | "clip-path"
                | "mask"
                | "filter"
                | "marker-start"
                | "marker-mid"
                | "marker-end"
        ) {
            if val.contains('\\')
                || val.contains("/*")
                || val.contains("*/")
                || val
                    .chars()
                    .any(|c| c.is_ascii_control() && !matches!(c, '\t' | '\n' | '\r'))
            {
                return false;
            }
            let compact: String = val
                .chars()
                .filter(|c| !c.is_ascii_control() && !c.is_ascii_whitespace())
                .collect();
            if css_danger.is_match(&compact) || css_images_fn.is_match(&val) {
                return false;
            }
            for cap in css_url.captures_iter(&val) {
                if cap[2].is_empty() {
                    return false;
                }
                let target = cap[1].trim().trim_matches(|c| c == '"' || c == '\'');
                if !frag_re.is_match(target) {
                    return false;
                }
            }
        }
    }

    true
}

fn is_allowed_svg_tag(local: &str) -> bool {
    matches!(
        local,
        "svg"
            | "g"
            | "defs"
            | "symbol"
            | "title"
            | "desc"
            | "switch"
            | "view"
            | "path"
            | "circle"
            | "ellipse"
            | "rect"
            | "line"
            | "polyline"
            | "polygon"
            | "text"
            | "tspan"
            | "textpath"
            | "lineargradient"
            | "radialgradient"
            | "stop"
            | "pattern"
            | "clippath"
            | "mask"
            | "marker"
            | "use"
            | "image"
            | "filter"
            | "fegaussianblur"
            | "feoffset"
            | "feblend"
            | "fecolormatrix"
            | "fecomponenttransfer"
            | "fefuncr"
            | "fefuncg"
            | "fefuncb"
            | "fefunca"
            | "fecomposite"
            | "feconvolvematrix"
            | "fediffuselighting"
            | "fedisplacementmap"
            | "fedistantlight"
            | "fedropshadow"
            | "feflood"
            | "femerge"
            | "femergenode"
            | "femorphology"
            | "fepointlight"
            | "fespecularlighting"
            | "fespotlight"
            | "fetile"
            | "feturbulence"
    )
}

fn is_allowed_svg_attr(local: &str) -> bool {
    if local.starts_with("aria-") {
        return local.len() > 5
            && local
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b == b'-');
    }
    matches!(
        local,
        "id" | "class"
            | "style"
            | "role"
            | "focusable"
            | "tabindex"
            | "data-name"
            | "version"
            | "baseprofile"
            | "viewbox"
            | "viewtarget"
            | "preserveaspectratio"
            | "zoomandpan"
            | "x"
            | "y"
            | "x1"
            | "y1"
            | "x2"
            | "y2"
            | "cx"
            | "cy"
            | "r"
            | "rx"
            | "ry"
            | "fx"
            | "fy"
            | "fr"
            | "dx"
            | "dy"
            | "width"
            | "height"
            | "d"
            | "points"
            | "pathlength"
            | "transform"
            | "transform-origin"
            | "fill"
            | "fill-opacity"
            | "fill-rule"
            | "stroke"
            | "stroke-width"
            | "stroke-opacity"
            | "stroke-linecap"
            | "stroke-linejoin"
            | "stroke-miterlimit"
            | "stroke-dasharray"
            | "stroke-dashoffset"
            | "opacity"
            | "color"
            | "stop-color"
            | "stop-opacity"
            | "flood-color"
            | "flood-opacity"
            | "lighting-color"
            | "clip-path"
            | "clip-rule"
            | "clippathunits"
            | "mask"
            | "maskunits"
            | "maskcontentunits"
            | "filter"
            | "filterunits"
            | "primitiveunits"
            | "gradientunits"
            | "gradienttransform"
            | "spreadmethod"
            | "patternunits"
            | "patterncontentunits"
            | "patterntransform"
            | "marker-start"
            | "marker-mid"
            | "marker-end"
            | "markerwidth"
            | "markerheight"
            | "markerunits"
            | "refx"
            | "refy"
            | "orient"
            | "offset"
            | "stddeviation"
            | "result"
            | "in"
            | "in2"
            | "mode"
            | "operator"
            | "type"
            | "values"
            | "tablevalues"
            | "slope"
            | "intercept"
            | "amplitude"
            | "exponent"
            | "k1"
            | "k2"
            | "k3"
            | "k4"
            | "scale"
            | "xchannelselector"
            | "ychannelselector"
            | "edgemode"
            | "kernelmatrix"
            | "kernelunitlength"
            | "order"
            | "divisor"
            | "bias"
            | "targetx"
            | "targety"
            | "preservealpha"
            | "radius"
            | "azimuth"
            | "elevation"
            | "pointsatx"
            | "pointsaty"
            | "pointsatz"
            | "limitingconeangle"
            | "specularconstant"
            | "specularexponent"
            | "diffuseconstant"
            | "surfacescale"
            | "basefrequency"
            | "numoctaves"
            | "seed"
            | "stitchtiles"
            | "font-family"
            | "font-size"
            | "font-style"
            | "font-variant"
            | "font-weight"
            | "text-anchor"
            | "text-decoration"
            | "dominant-baseline"
            | "alignment-baseline"
            | "letter-spacing"
            | "word-spacing"
            | "startoffset"
            | "lengthadjust"
            | "textlength"
            | "method"
            | "spacing"
            | "vector-effect"
            | "paint-order"
            | "shape-rendering"
            | "text-rendering"
            | "image-rendering"
            | "color-interpolation"
            | "color-interpolation-filters"
            | "color-rendering"
            | "visibility"
            | "display"
            | "overflow"
            | "enable-background"
            | "mix-blend-mode"
            | "isolation"
            | "pointer-events"
            | "href"
            | "src"
            | "alt"
            | "title"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_valid_svgs_with_gradients_use_fragments_and_raster_data_uri() {
        assert!(validate_svg_upload(
            br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-label="Logo"><title>Logo &amp; Mark</title><defs><linearGradient id="g"><stop offset="0%" stop-color="#fff"/></linearGradient></defs><rect fill="url(#g)" width="10" height="10"/><use href="#g"/></svg>"##
        ));
        assert!(validate_svg_upload(
            b"\xef\xbb\xbf<?xml version=\"1.0\" encoding=\"UTF-8\"?><svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\"><image xlink:href=\"data:image/png;base64,iVBORw0KGgo=\"/></svg>"
        ));
        assert!(validate_svg_upload(
            br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>"#
        ));
        assert!(validate_svg_upload(
            br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0%" stop-color="#000"/></linearGradient></defs><rect style="fill:url(#g);image-rendering:crisp-edges;background-image:none" width="10" height="10"/></svg>"##
        ));
    }

    #[test]
    fn rejects_mismatched_and_unclosed_tags() {
        assert!(!validate_svg_upload(br#"<svg><path></g></svg>"#));
        assert!(!validate_svg_upload(br#"<svg><path></svg>"#));
        assert!(!validate_svg_upload(br#"<svg><g><rect/></svg>"#));
        assert!(!validate_svg_upload(br#"<svg></svg><svg></svg>"#));
        assert!(!validate_svg_upload(br#"<svg></SVG>"#));
        assert!(!validate_svg_upload(br#"<svg><g></g></g></svg>"#));
    }

    #[test]
    fn rejects_xss_dtd_external_uris_unknown_attrs_and_dangerous_css() {
        let attacks: &[&[u8]] = &[
            b"",
            b"<html><body></body></html>",
            br#"<svg/onload=alert(1)></svg>"#,
            br#"<svg onload="alert(1)"/>"#,
            br#"<svg><script>alert(1)</script></svg>"#,
            br#"<svg><foreignObject><body xmlns="http://www.w3.org/1999/xhtml"/></foreignObject></svg>"#,
            br#"<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>"#,
            br#"<?xml-stylesheet type="text/xsl" href="evil.xsl"?><svg/>"#,
            br#"<svg><![CDATA[<script>alert(1)</script>]]></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.example/sprite.svg#a"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.example/x.png"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,PHN2Zz4="/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:url(https://evil.example/x)"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="@import url(#a)"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(javascript:alert(1))"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:\75rl(#a)"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><image href="&#x6a;avascript:alert(1)"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><style>body{display:none}</style></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><style>rect{background-image:image-set("https://evil.example/a.png" 1x)}</style><rect width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:image-set('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image: -webkit-image-set('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background: no-repeat image-set('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:image('https://evil.example/a.png')" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:cross-fade('https://evil.example/a.png', 'https://evil.example/b.png')" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:-webkit-cross-fade('https://evil.example/a.png', 'https://evil.example/b.png', 50%)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:src('https://evil.example/a.png')" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:IMAGE-SET ('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background-image:&#x69;mage-set('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect fill="image-set('https://evil.example/a.png' 1x)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:ur/**/l(https://evil.example/a.png)" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="/* comment */ fill:red" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="background:url(https://evil.example/unclosed" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(#g) url(https://evil.example/unclosed" width="10" height="10"/></svg>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg" evilattr="1"/>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg" id="a" id="b"/>"#,
            br#"<svg xmlns="http://www.w3.org/2000/svg">&unknown;</svg>"#,
            b"<svg>\x00</svg>",
            br#"<?xml version="1.0" encoding="ISO-8859-1"?><svg/>"#,
            br#"<svg xmlns="http://evil.example/ns"/>"#,
            br#"<evil:svg/>"#,
            b"stray text<svg/>",
        ];
        for payload in attacks {
            assert!(
                !validate_svg_upload(payload),
                "expected attack SVG to be rejected: {}",
                String::from_utf8_lossy(payload)
            );
        }
    }

    #[test]
    fn enforces_max_size_and_nesting_depth() {
        let mut deep = String::new();
        for _ in 0..(MAX_SVG_DEPTH + 2) {
            deep.push_str("<g>");
        }
        for _ in 0..(MAX_SVG_DEPTH + 2) {
            deep.push_str("</g>");
        }
        let wrapped = format!("<svg>{deep}</svg>");
        assert!(!validate_svg_upload(wrapped.as_bytes()));

        let ok = br#"<svg><rect width="1" height="1"/></svg>"#;
        assert!(!validate_svg_bytes(ok, ok.len() - 1));
    }
}
