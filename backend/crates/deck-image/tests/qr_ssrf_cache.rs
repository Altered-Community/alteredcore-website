use deck_image::{
    DeckImageCache, DeckImageCacheKey, cache_filename, cache_prefix, generate_qr_matrix,
    is_disallowed_hostname, is_public_ip, validate_fetch_url,
};
use std::net::IpAddr;
use std::time::{Duration, SystemTime};
use tempfile::TempDir;

#[test]
fn qr_matrix_versions_finder_patterns_and_bounds() {
    // Card reference (23 bytes -> V2: 25x25)
    let card_qr = generate_qr_matrix("ALT_EOLE_B_OR_109_U_374").expect("card ref QR");
    assert_eq!(25, card_qr.size());

    // Deterministic across calls
    assert_eq!(
        card_qr.to_rows(),
        generate_qr_matrix("ALT_EOLE_B_OR_109_U_374")
            .unwrap()
            .to_rows()
    );

    // Verify 7x7 top-left finder pattern: solid outer border + 3x3 center
    for i in 0..7 {
        assert!(card_qr.is_dark(0, i));
        assert!(card_qr.is_dark(6, i));
        assert!(card_qr.is_dark(i, 0));
        assert!(card_qr.is_dark(i, 6));
    }
    for r in 2..=4 {
        for c in 2..=4 {
            assert!(card_qr.is_dark(r, c));
        }
    }

    // Typical deck URL (~82 chars -> V6: 41x41)
    let url = "https://alteredcore.org/pages/deck?id=01900000-0000-7000-8000-00000000000a";
    let url_qr = generate_qr_matrix(url).expect("deck url QR");
    assert!(url_qr.size() >= 29 && url_qr.size() <= 41);

    // Empty and > 103-byte inputs return None
    assert!(generate_qr_matrix("").is_none());
    assert!(generate_qr_matrix(&"a".repeat(104)).is_none());
}

#[test]
fn ssrf_blocks_private_ips_and_internal_hosts() {
    for bad_ip in [
        "0.0.0.1",
        "10.0.0.1",
        "100.64.0.1",
        "127.0.0.1",
        "169.254.169.254",
        "172.16.0.1",
        "192.168.1.1",
        "198.18.0.1",
        "224.0.0.1",
        "::",
        "::1",
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.1",
        "64:ff9b::10.0.0.1",
        "fc00::1",
        "fe80::1",
        "ff02::1",
        "2001:db8::1",
    ] {
        let ip: IpAddr = bad_ip.parse().expect("valid ip literal");
        assert!(!is_public_ip(ip), "expected non-public: {bad_ip}");
    }

    for good_ip in ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"] {
        let ip: IpAddr = good_ip.parse().expect("valid ip literal");
        assert!(is_public_ip(ip), "expected public: {good_ip}");
    }

    assert!(is_disallowed_hostname("localhost"));
    assert!(is_disallowed_hostname("api.localhost"));
    assert!(is_disallowed_hostname("seaweedfs"));
    assert!(is_disallowed_hostname("service.internal"));
    assert!(!is_disallowed_hostname("cdn.alteredcore.org"));

    assert!(validate_fetch_url("https://cdn.alteredcore.org/cards/en/CORE/ALT_CORE_B_AX_01_C.webp", &[], true).is_some());
    assert!(validate_fetch_url("http://127.0.0.1/secret.png", &[], true).is_none());
    assert!(validate_fetch_url("http://169.254.169.254/latest/meta-data", &[], true).is_none());
    assert!(validate_fetch_url("file:///etc/passwd", &[], true).is_none());
    assert!(validate_fetch_url("https://user:pass@cdn.alteredcore.org/x.webp", &[], true).is_none());

    // Explicit allowlist overrides SSRF block for local dev CDN
    assert!(
        validate_fetch_url(
            "https://cdn.altered.local.gd/cards/en/CORE/ALT_CORE_B_AX_01_C.webp",
            &["cdn.altered.local.gd".to_owned()],
            true
        )
        .is_some()
    );
    assert!(
        validate_fetch_url("http://127.0.0.1:8333/cards/x.webp", &["127.0.0.1".to_owned()], true)
            .is_some()
    );
}

#[test]
fn disk_cache_keys_atomic_write_ttl_and_purge() {
    let tmp = TempDir::new().expect("tempdir");
    let cache = DeckImageCache::new(tmp.path(), Duration::from_secs(3600));

    let origin = "https://altered.example.test";
    let id_a = "01900000-0000-7000-8000-00000000000a";
    let id_b = "01900000-0000-7000-8000-00000000000b";

    // Deterministic prefix/filename format
    let prefix = cache_prefix(id_a, "en", origin);
    assert!(prefix.starts_with("01900000-0000-7000-8000-00000000000a-en-"));
    assert_eq!(
        format!("{prefix}aaaaaaaaaa-17.jpg"),
        cache_filename(id_a, "en", "aaaaaaaaaa", origin)
    );
    // Same inputs produce identical filenames
    assert_eq!(
        cache_filename(id_a, "en", "aaaaaaaaaa", origin),
        cache_filename(&id_a.to_uppercase(), "en", "aaaaaaaaaa", origin)
    );

    // Invalid keys rejected
    let bad_key = DeckImageCacheKey::new("../etc/passwd", "en", "aaaaaaaaaa", origin);
    assert!(cache.path_for(&bad_key).is_err());
    let bad_ver = DeckImageCacheKey::new(id_a, "en", "not-hex!", origin);
    assert!(cache.path_for(&bad_ver).is_err());

    // Atomic write & read round-trip + old version pruning
    let key_a1 = DeckImageCacheKey::new(id_a, "en", "aaaaaaaaaa", origin);
    let key_a2 = DeckImageCacheKey::new(id_a, "en", "bbbbbbbbbb", origin);
    let key_b1 = DeckImageCacheKey::new(id_b, "en", "cccccccccc", origin);

    let p_a1 = cache.write_atomic(&key_a1, b"jpg-a1").expect("write a1");
    assert_eq!(Some(b"jpg-a1".to_vec()), cache.read_fresh(&key_a1));

    // Writing a newer version of the same (deck, lang, origin) removes v1 automatically
    let p_a2 = cache.write_atomic(&key_a2, b"jpg-a2").expect("write a2");
    assert!(!p_a1.exists(), "old version should be deleted");
    assert!(p_a2.exists());
    assert_eq!(Some(b"jpg-a2".to_vec()), cache.read_fresh(&key_a2));

    // Overwriting existing version works cleanly on Windows
    cache
        .write_atomic(&key_a2, b"jpg-a2-updated")
        .expect("overwrite a2");
    assert_eq!(Some(b"jpg-a2-updated".to_vec()), cache.read_fresh(&key_a2));

    // Re-create a1 and write b1 to test TTL freshness and stale sweep
    std::fs::write(&p_a1, b"jpg-a1").unwrap();
    let p_b1 = cache.write_atomic(&key_b1, b"jpg-b1").expect("write b1");

    let now = SystemTime::now();
    set_mtime(&p_a1, now - Duration::from_secs(100)); // fresh (< 3600s)
    set_mtime(&p_a2, now - Duration::from_secs(3600)); // exact boundary -> expired
    set_mtime(&p_b1, now - Duration::from_secs(90_000)); // expired

    assert!(cache.is_fresh_at(&p_a1, now));
    assert!(!cache.is_fresh_at(&p_a2, now));
    assert!(!cache.is_fresh_at(&tmp.path().join("missing.jpg"), now));

    // TTL = 0 disables cache reuse
    let zero_ttl = DeckImageCache::new(tmp.path(), Duration::ZERO);
    assert!(!zero_ttl.is_fresh_at(&p_a1, now));

    // Bounded stale sweep removes at most max_delete=1 and keeps fresh file
    assert_eq!(1, cache.purge_stale_at(now, 1));
    assert!(p_a1.is_file());

    // Orphan .tmp file reaped by stale sweep
    let orphan_tmp = tmp.path().join("orphan.tmp");
    std::fs::write(&orphan_tmp, b"tmp").unwrap();
    set_mtime(&orphan_tmp, now - Duration::from_secs(700));
    assert!(cache.purge_stale_at(now, 10) >= 1);
    assert!(!orphan_tmp.exists());

    // Per-deck purge removes ALL languages and origins for deck A while leaving deck B intact
    let key_a_fr = DeckImageCacheKey::new(id_a, "fr", "aaaaaaaaaa", origin);
    let key_a_other = DeckImageCacheKey::new(id_a, "en", "aaaaaaaaaa", "https://other.example.test");
    let p_a_fr = cache.write_atomic(&key_a_fr, b"jpg-fr").unwrap();
    let p_a_other = cache.write_atomic(&key_a_other, b"jpg-other").unwrap();
    std::fs::write(&p_b1, b"jpg-b1").unwrap();

    assert_eq!(3, cache.purge_deck(id_a)); // p_a1 + p_a_fr + p_a_other
    assert!(!p_a1.exists());
    assert!(!p_a_fr.exists());
    assert!(!p_a_other.exists());
    assert!(p_b1.is_file());
    assert_eq!(0, cache.purge_deck("*"));
}

fn set_mtime(path: &std::path::Path, time: SystemTime) {
    let f = std::fs::OpenOptions::new().write(true).open(path).unwrap();
    f.set_modified(time).unwrap();
}
