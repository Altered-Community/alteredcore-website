mod common;

use std::collections::HashMap;

use axum::body::Body;
use axum::http::{Method, Request, StatusCode, header};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use tempfile::TempDir;
use tower::ServiceExt;

use alteredcore_server::api::admin::{
    ADMIN_UPLOAD_IMAGE_EXTS, escape_like_pattern, group_exceeds_caller, is_safe_http_url,
    is_safe_url, safe_unlink_upload, slugify, validate_svg_upload, validate_upload_path,
};
use alteredcore_server::auth::rbac::UserGroup;
use common::{MultipartPart, TestHarness, make_test_png, read_json};

#[tokio::test]
async fn admin_media_library_uploads_svg_security_and_editor_upload() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // Create valid folder
    let mk_ok = h
        .admin_json_req(
            Method::POST,
            "/api/v1/admin/media/folders",
            json!({ "folder": "gallery-1" }),
        )
        .await;
    assert_eq!(mk_ok.status(), StatusCode::CREATED);

    // Reject invalid folder names (traversal, plugin p_ prefix, dotfiles, uppercase)
    for bad in ["../escape", "p_custom", ".hidden", "bad/name", "a\\b"] {
        let resp = h
            .admin_json_req(
                Method::POST,
                "/api/v1/admin/media/folders",
                json!({ "folder": bad }),
            )
            .await;
        assert_eq!(
            resp.status(),
            StatusCode::BAD_REQUEST,
            "folder '{bad}' must be rejected"
        );
    }

    let png = make_test_png(32, 24);

    // Upload to a nonexistent custom folder -> rejected 404 without creating the folder on disk
    let missing_folder_png = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/media/files",
            vec![
                MultipartPart::text("folder", "nonexistent-custom"),
                MultipartPart::file("file", "hero.png", "image/png", png.clone()),
            ],
        )
        .await;
    assert_eq!(missing_folder_png.status(), StatusCode::NOT_FOUND);
    assert!(
        !h.state.config.uploads_dir.join("nonexistent-custom").exists(),
        "must not auto-create nonexistent custom media folder"
    );

    // Upload to default built-in `general` folder succeeds even before directory exists on disk
    let general_png = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/media/files",
            vec![
                MultipartPart::text("folder", "general"),
                MultipartPart::file("file", "default.png", "image/png", png.clone()),
            ],
        )
        .await;
    assert_eq!(general_png.status(), StatusCode::CREATED);

    // Upload valid PNG -> converted to .webp on disk
    let up_png = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/media/files",
            vec![
                MultipartPart::text("folder", "gallery-1"),
                MultipartPart::file("file", "hero.png", "image/png", png.clone()),
            ],
        )
        .await;
    assert_eq!(up_png.status(), StatusCode::CREATED);
    let up_body = read_json(up_png).await;
    let saved_path = up_body["path"].as_str().unwrap().to_string();
    assert!(saved_path.starts_with("uploads/gallery-1/"));
    assert!(saved_path.ends_with(".webp"));
    let disk_path = h
        .state
        .config
        .uploads_dir
        .join(saved_path.strip_prefix("uploads/").unwrap());
    assert!(disk_path.is_file());

    // Upload clean SVG -> accepted
    let clean_svg = br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#2563eb"/></svg>"##;
    let up_svg = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/media/files",
            vec![
                MultipartPart::text("folder", "gallery-1"),
                MultipartPart::file("file", "icon.svg", "image/svg+xml", clean_svg.to_vec()),
            ],
        )
        .await;
    assert_eq!(up_svg.status(), StatusCode::CREATED);
    let svg_path = read_json(up_svg).await["path"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(svg_path.ends_with(".svg"));

    // Malicious SVGs -> rejected 400
    let bad_svgs: &[&[u8]] = &[
        br#"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>"#,
        br#"<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"/>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.example/a.svg#x"/></svg>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.example/track)"/></svg>"#,
        br#"<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>xss</div></foreignObject></svg>"#,
    ];
    for (idx, bad) in bad_svgs.iter().enumerate() {
        let resp = h
            .admin_multipart(
                Method::POST,
                "/api/v1/admin/media/files",
                vec![
                    MultipartPart::text("folder", "gallery-1"),
                    MultipartPart::file("file", "evil.svg", "image/svg+xml", bad.to_vec()),
                ],
            )
            .await;
        assert_eq!(
            resp.status(),
            StatusCode::BAD_REQUEST,
            "malicious SVG #{idx} must be rejected"
        );
    }

    // TinyMCE editor-upload accepts PNG -> { location } and REJECTS SVG
    let ed_ok = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/media/editor-upload",
            vec![MultipartPart::file("file", "paste.png", "image/png", png)],
        )
        .await;
    assert_eq!(ed_ok.status(), StatusCode::OK);
    let ed_loc = read_json(ed_ok).await["location"]
        .as_str()
        .unwrap()
        .to_string();
    assert!(ed_loc.contains("uploads/editor/"));
    assert!(ed_loc.ends_with(".webp"));

    let ed_svg = h
        .admin_multipart(
            Method::POST,
            "/api/v1/admin/media/editor-upload",
            vec![MultipartPart::file(
                "file",
                "vector.svg",
                "image/svg+xml",
                clean_svg.to_vec(),
            )],
        )
        .await;
    assert_eq!(
        ed_svg.status(),
        StatusCode::BAD_REQUEST,
        "editor-upload must reject SVG (raster-only)"
    );

    // List files in folder -> 2 files
    let listed = h
        .admin_get("/api/v1/admin/media/files?folder=gallery-1")
        .await;
    assert_eq!(listed.status(), StatusCode::OK);
    assert_eq!(
        read_json(listed).await["images"].as_array().unwrap().len(),
        2
    );

    // Delete uploaded file -> removed from disk; traversal rejected
    let fname = saved_path.rsplit('/').next().unwrap();
    let del_ok = h
        .admin_json_req(
            Method::DELETE,
            "/api/v1/admin/media/files",
            json!({ "folder": "gallery-1", "file": fname }),
        )
        .await;
    assert_eq!(del_ok.status(), StatusCode::OK);
    assert!(!disk_path.exists());

    let del_trav = h
        .admin_json_req(
            Method::DELETE,
            "/api/v1/admin/media/files",
            json!({ "folder": "gallery-1", "file": "../secret.png" }),
        )
        .await;
    assert_eq!(del_trav.status(), StatusCode::BAD_REQUEST);
}

#[test]
fn admin_security_helpers_parity() {
    // Slugify
    assert_eq!(slugify("Hello, World! 2026"), "hello-world-2026");
    assert_eq!(slugify("  ---A__B---  "), "a-b");

    // SQL LIKE wildcard escaping
    assert_eq!(escape_like_pattern("100%_test\\path"), r"100\%\_test\\path");
    assert_eq!(escape_like_pattern("plain-query"), "plain-query");

    // URL safety
    assert!(is_safe_http_url("https://altered.gg/decks"));
    assert!(is_safe_http_url("http://example.org/x"));
    assert!(!is_safe_http_url("javascript:alert(1)"));
    assert!(!is_safe_http_url("data:text/html,<script>"));
    assert!(is_safe_url("/cards", true, true, false));
    assert!(is_safe_url("#", true, true, false));
    assert!(!is_safe_url("#", true, false, false));
    assert!(!is_safe_url("//evil.com/phish", true, true, false));
    assert!(!is_safe_url("vbscript:msgbox(1)", true, true, true));

    // SVG validation
    assert!(validate_svg_upload(
        br#"<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop offset="0%"/></linearGradient></defs><rect fill="url(#g)" width="10" height="10"/></svg>"#
    ));
    assert!(!validate_svg_upload(
        br#"<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>"#
    ));
    assert!(!validate_svg_upload(
        br#"<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml;base64,PHN2Zz4="/></svg>"#
    ));

    // Upload path containment & safe unlink
    let tmp = TempDir::new().unwrap();
    let news_dir = tmp.path().join("news");
    std::fs::create_dir_all(&news_dir).unwrap();
    let img = news_dir.join("cover.webp");
    std::fs::write(&img, b"fake").unwrap();

    assert_eq!(
        validate_upload_path(
            "uploads/news/cover.webp",
            tmp.path(),
            &["news"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            true
        )
        .as_deref(),
        Some("uploads/news/cover.webp")
    );
    assert!(
        validate_upload_path(
            "uploads/news/../secret.webp",
            tmp.path(),
            &["news"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            false
        )
        .is_none()
    );
    assert!(
        validate_upload_path(
            "uploads/other/cover.webp",
            tmp.path(),
            &["news"],
            ADMIN_UPLOAD_IMAGE_EXTS,
            false
        )
        .is_none()
    );
    assert!(safe_unlink_upload(
        "uploads/news/cover.webp",
        tmp.path(),
        &["news"],
        ADMIN_UPLOAD_IMAGE_EXTS
    ));
    assert!(!img.exists());

    // Anti-privilege-escalation: group_exceeds_caller
    let editor = UserGroup {
        id: 2,
        name: "Editor".into(),
        slug: "editor".into(),
        can_access_admin: true,
        can_create: true,
        can_edit: true,
        sections: vec!["news".into(), "pages".into()],
        ..Default::default()
    };
    let subset = UserGroup {
        id: 3,
        name: "Junior".into(),
        slug: "junior".into(),
        can_access_admin: true,
        can_edit: true,
        sections: vec!["news".into()],
        ..Default::default()
    };
    let higher_cap = UserGroup {
        can_delete: true,
        ..subset.clone()
    };
    let higher_sec = UserGroup {
        sections: vec!["news".into(), "users".into()],
        ..subset.clone()
    };
    assert!(!group_exceeds_caller(&subset, &editor));
    assert!(group_exceeds_caller(&higher_cap, &editor));
    assert!(group_exceeds_caller(&higher_sec, &editor));
}

#[tokio::test]
async fn admin_multipart_limits_and_error_propagation() {
    let h = TestHarness::new(HashMap::new(), HashMap::new()).await;

    // 1. Payload > 2 MiB (3 MiB valid-size upload body, non-image bytes) must NOT be cut off
    //    by Axum's default 2 MiB limit — it reaches the handler and returns 400 validation error.
    let boundary = "lot0boundary";
    let mut three_mb = Vec::with_capacity(3 * 1024 * 1024 + 512);
    three_mb.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"big.png\"\r\nContent-Type: image/png\r\n\r\n"
        )
        .as_bytes(),
    );
    three_mb.resize(three_mb.len() + 3 * 1024 * 1024, b'x');
    three_mb.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let over_2mb = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/admin/media/files")
                .header(header::COOKIE, &h.session_cookie)
                .header("x-csrf-token", &h.csrf_token)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(three_mb))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        over_2mb.status(),
        StatusCode::BAD_REQUEST,
        "3 MiB multipart upload must pass DefaultBodyLimit (10 MiB) and reach validation"
    );

    // 2. Payload > 10 MiB must return 413 Payload Too Large (not swallowed as 400 'No file').
    let mut over_10mb = Vec::with_capacity(11 * 1024 * 1024 + 512);
    over_10mb.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"huge.png\"\r\nContent-Type: image/png\r\n\r\n"
        )
        .as_bytes(),
    );
    over_10mb.resize(over_10mb.len() + 11 * 1024 * 1024, b'x');
    over_10mb.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let too_large = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/api/v1/admin/media/files")
                .header(header::COOKIE, &h.session_cookie)
                .header("x-csrf-token", &h.csrf_token)
                .header(
                    header::CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(over_10mb))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(too_large.status(), StatusCode::PAYLOAD_TOO_LARGE);

    // 3. Malformed multipart must return 400 malformed_multipart (not swallowed).
    for uri in [
        "/api/v1/admin/media/files",
        "/api/v1/admin/media/editor-upload",
        "/api/v1/admin/features/events/frontier-logo",
        "/api/v1/admin/features/events/bga/upload",
    ] {
        let bad = h
            .app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri(uri)
                    .header(header::COOKIE, &h.session_cookie)
                    .header("x-csrf-token", &h.csrf_token)
                    .header(
                        header::CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(format!("--{boundary}\r\ntruncated-garbage")))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::BAD_REQUEST, "{uri} status");
        let bytes = bad.into_body().collect().await.unwrap().to_bytes();
        let body: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(body["code"], "malformed_multipart", "{uri} error code");
    }
}
