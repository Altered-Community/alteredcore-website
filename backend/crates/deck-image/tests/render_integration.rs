use deck_image::{
    AssetPaths, BiomeVariant, Catalog, CdnConfig, DECK_UNIQUE_H, DECK_UNIQUE_W, DeckCardInput,
    DeckHeroInput, DeckImageCache, DeckImageRenderer, DeckInput, DeckOwner, DeckStatsInput,
    EchoEffectField, FontSet, HttpImageLoader, HttpImageLoaderConfig, ImageLoader, LocalizedText,
    MemoryImageLoader, MemoryUniqueProvider, NoopImageLoader, NoopUniqueProvider, OUTPUT_HEIGHT,
    OUTPUT_WIDTH, RenderAssets, UniqueArtistInfo, UniqueCardAssets, UniqueCardData,
    UniqueFactionInfo, UniqueFrame, UniqueNamedField, UniqueSetInfo, biome_variants,
    card_image_url, encode_solid_png, hero_banner_url, main_font_px, parse_unique_lines,
    render_unique_card, select_unique_frame, unique_art_urls,
};
use image::{Rgba, RgbaImage};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use tempfile::TempDir;

fn site_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..")
}

fn shared_repo_assets() -> Arc<RenderAssets> {
    static ASSETS: OnceLock<Arc<RenderAssets>> = OnceLock::new();
    Arc::clone(ASSETS.get_or_init(|| {
        Arc::new(
            RenderAssets::from_paths(&AssetPaths::from_site_root(site_root()), test_cdn())
                .expect("load repo assets & fonts including woff2"),
        )
    }))
}

fn test_cdn() -> CdnConfig {
    CdnConfig::new(
        "https://cdn.example.test",
        Some("https://community.example.test".to_owned()),
    )
}

fn sample_deck() -> DeckInput {
    DeckInput {
        id: Some("01900000-0000-7000-8000-000000000042".to_owned()),
        name: "Lyra Festival Tempo".to_owned(),
        format: "frontier".to_owned(),
        is_public: true,
        updated_at: Some("2026-06-01T10:30:00Z".to_owned()),
        created_at: Some("2026-05-01T00:00:00Z".to_owned()),
        owner: Some(DeckOwner {
            pseudo: Some("Alice".to_owned()),
        }),
        user: None,
        stats: Some(DeckStatsInput {
            hero: Some(DeckHeroInput {
                reference: "ALT_CORE_B_LY_01_C".to_owned(),
                name: "Nevenka & Blotch".to_owned(),
                ..Default::default()
            }),
        }),
        cards: vec![
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_04_C".to_owned(),
                quantity: 2,
                name: "Lyra Cloth Dancer".to_owned(),
                card_type_reference: "CHARACTER".to_owned(),
                main_cost: Some(2),
                recall_cost: Some(2),
                ocean_power: Some(2),
                mountain_power: Some(1),
                forest_power: Some(2),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_04_R1".to_owned(),
                quantity: 1,
                name: "Lyra Cloth Dancer".to_owned(),
                card_type_reference: "CHARACTER".to_owned(),
                main_cost: Some(2),
                recall_cost: Some(1),
                ocean_power: Some(3),
                mountain_power: Some(1),
                forest_power: Some(2),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_22_C".to_owned(),
                quantity: 3,
                name: "Paint Prison".to_owned(),
                card_type_reference: "SPELL".to_owned(),
                main_cost: Some(3),
                recall_cost: Some(3),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_29_C".to_owned(),
                quantity: 2,
                name: "Ouroboros, Lyra Bastion".to_owned(),
                card_type_reference: "LANDMARK_PERMANENT".to_owned(),
                main_cost: Some(4),
                recall_cost: Some(4),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_EOLE_B_LY_109_U_374".to_owned(),
                quantity: 1,
                name: "Esmeralda".to_owned(),
                card_type_reference: "CHARACTER".to_owned(),
                main_cost: Some(3),
                recall_cost: Some(2),
                ocean_power: Some(4),
                mountain_power: Some(3),
                forest_power: Some(1),
                ..Default::default()
            },
        ],
    }
}

fn sample_unique_card() -> UniqueCardData {
    UniqueCardData {
        reference: "ALT_EOLE_B_LY_109_U_374".to_owned(),
        name: LocalizedText::Plain("Esmeralda".to_owned()),
        faction: Some(UniqueFactionInfo {
            code: "LY".to_owned(),
        }),
        card_type: Some(UniqueNamedField {
            name: LocalizedText::Plain("Character".to_owned()),
        }),
        card_sub_types: vec![UniqueNamedField {
            name: LocalizedText::Plain("Artist".to_owned()),
        }],
        main_cost: Some(3),
        recall_cost: Some(2),
        forest_power: Some(1),
        mountain_power: Some(3),
        ocean_power: Some(4),
        display_powers: None,
        main_effect: Some(LocalizedText::Plain(
            "{J} You may give a Character [Anchored] and [Fleeting].  {H} Draw {1} card (if #Lyra#).".to_owned(),
        )),
        echo_effect: Some(EchoEffectField::Single(LocalizedText::Plain(
            "{D} : [Resupply].".to_owned(),
        ))),
        collector_number_formatted_id: Some("EOLE-LY-109-U-374".to_owned()),
        set: Some(UniqueSetInfo {
            code: "EOLE".to_owned(),
        }),
        artists: vec![UniqueArtistInfo {
            name: "Tarzan".to_owned(),
        }],
        has_community_images: None,
        image_version: None,
    }
}

fn assert_send_sync<T: Send + Sync>() {}

#[test]
fn core_types_are_send_and_sync() {
    assert_send_sync::<DeckImageRenderer>();
    assert_send_sync::<DeckImageCache>();
    assert_send_sync::<HttpImageLoader>();
    assert_send_sync::<FontSet>();
    assert_send_sync::<RenderAssets>();
}

#[test]
fn unique_card_markup_frame_selection_and_biome_variants_parity() {
    // Parity with DeckUniqueAssetsTest.php
    let lines_dbl = parse_unique_lines("{H} Ligne 1.  {J} Ligne 2.  {R} Ligne 3.");
    let lines_lf = parse_unique_lines("{H} Ligne 1.\n{J} Ligne 2.\n{R} Ligne 3.");
    let lines_crlf = parse_unique_lines("{H} Ligne 1.\r\n{J} Ligne 2.\r\n{R} Ligne 3.");
    assert_eq!(3, lines_dbl.len());
    assert_eq!(lines_dbl, lines_lf);
    assert_eq!(lines_dbl, lines_crlf);

    let three_short = "Je suis [Gigant].  {H} Piochez.  {R} [Ravitaillez].";
    let four_short_dbl = "Je suis [Gigant].  Je suis [Coriace 1].  {H} Piochez.  {R} [Ravitaillez].";
    let four_short_lf = "Je suis [Gigant].\nJe suis [Coriace 1].\n{H} Piochez.\n{R} [Ravitaillez].";

    let mk = |main: &str, echo: Option<&str>| UniqueCardData {
        reference: "ALT_CORE_B_LY_01_U_1".to_owned(),
        main_effect: Some(LocalizedText::Plain(main.to_owned())),
        echo_effect: echo.map(|e| EchoEffectField::Single(LocalizedText::Plain(e.to_owned()))),
        ..Default::default()
    };

    assert_eq!(UniqueFrame::T3, select_unique_frame(&mk(three_short, None), "fr"));
    assert_eq!(UniqueFrame::T1, select_unique_frame(&mk(three_short, Some("{D} : Piochez.")), "fr"));
    assert_eq!(UniqueFrame::T4, select_unique_frame(&mk(four_short_dbl, None), "fr"));
    assert_eq!(UniqueFrame::T2, select_unique_frame(&mk(four_short_dbl, Some("{D} : Piochez.")), "fr"));
    assert_eq!(UniqueFrame::T4, select_unique_frame(&mk(four_short_lf, None), "fr"));
    assert_eq!(UniqueFrame::T2, select_unique_frame(&mk(four_short_lf, Some("{D} : Piochez.")), "fr"));

    let four_med = parse_unique_lines(
        "Si j'ai au moins 1 boost : Je suis [Éternel].  À la tombée de la Nuit — Je perds 1 boost.  {J} S'il y a au moins une carte dans vos Repères : Je gagne 1 boost.  {R} [Ravitaillez].",
    );
    assert_eq!(4, four_med.len());
    assert_eq!(28, main_font_px(&four_med));
    assert_eq!(31, main_font_px(&parse_unique_lines(three_short)));

    let extreme = format!(
        "{}  {}  {}  {}",
        "a".repeat(150),
        "b".repeat(150),
        "c".repeat(150),
        "d".repeat(150)
    );
    assert_eq!(15, main_font_px(&parse_unique_lines(&extreme)));

    // Biome variants
    assert_eq!(
        [BiomeVariant::Small, BiomeVariant::Mid, BiomeVariant::Big],
        biome_variants([1, 3, 4])
    );
    assert_eq!(
        [BiomeVariant::Zero, BiomeVariant::Mid, BiomeVariant::Big],
        biome_variants([0, 2, 5])
    );
    assert_eq!(
        [BiomeVariant::Zero, BiomeVariant::Mid, BiomeVariant::Zero],
        biome_variants([0, 3, 0])
    );
    assert_eq!(
        [BiomeVariant::Mid, BiomeVariant::Mid, BiomeVariant::Mid],
        biome_variants([2, 2, 2])
    );
}

#[test]
fn unique_card_face_renders_exact_dimensions_with_real_assets_and_woff2_fonts() {
    let assets = shared_repo_assets();
    assert!(
        assets.unique_rendering_available(),
        "real repo should supply unique frames + alteredicons/circled woff2 fonts"
    );

    let art = RgbaImage::from_pixel(600, 800, Rgba([40, 120, 180, 255]));
    let unique = sample_unique_card();
    let face = render_unique_card(&unique, Some(&art), "en", &assets.fonts, &assets.unique_assets)
        .expect("render unique face");

    assert_eq!(DECK_UNIQUE_W, face.width());
    assert_eq!(DECK_UNIQUE_H, face.height());

    // QR code white center pad is rendered around (84.6% * 744 = 629, 86.5% * 1039 = 899)
    let qr_x = (0.846 * DECK_UNIQUE_W as f32) as u32;
    let qr_y = (0.865 * DECK_UNIQUE_H as f32) as u32;
    // Sample the QR region and confirm both bright (white) and dark (ink) pixels exist
    let mut saw_bright = false;
    let mut saw_dark = false;
    for y in (qr_y - 50)..(qr_y + 50) {
        for x in (qr_x - 50)..(qr_x + 50) {
            let p = face.get_pixel(x, y).0;
            if p[0] > 230 && p[1] > 230 && p[2] > 230 {
                saw_bright = true;
            }
            if p[0] < 30 && p[1] < 30 && p[2] < 30 {
                saw_dark = true;
            }
        }
    }
    assert!(saw_bright && saw_dark, "unique card QR code must contain both light and dark modules");

    // Edge case PFA-009: 1x1 art + empty assets never panics
    let tiny_art = RgbaImage::from_pixel(1, 1, Rgba([10, 20, 30, 255]));
    let fallback_face = render_unique_card(
        &unique,
        Some(&tiny_art),
        "en",
        &assets.fonts,
        &UniqueCardAssets::default(),
    )
    .expect("1x1 art unique render");
    assert_eq!((DECK_UNIQUE_W, DECK_UNIQUE_H), fallback_face.dimensions());
}

#[test]
fn figtree_woff2_fallback_font_loads_cleanly() {
    let figtree_path = site_root().join("design-system/fonts/figtree/figtree-latin-wght-normal.woff2");
    let bytes = std::fs::read(&figtree_path).expect("read figtree woff2");
    let fonts = FontSet::from_single_font_bytes(&bytes).expect("decompress figtree woff2");
    let assets = RenderAssets::new(fonts, Catalog::default(), test_cdn());
    let renderer = DeckImageRenderer::new(assets);
    let output = renderer
        .render_jpeg_sync(&sample_deck(), "en", "", &Default::default())
        .expect("render with figtree fallback font");
    assert_valid_2400x1260_jpeg(&output.jpeg);
}

#[tokio::test]
async fn full_2400x1260_deck_jpeg_render_with_mocks_and_uniques() {
    let cdn = test_cdn();
    let renderer = DeckImageRenderer::from_arc(shared_repo_assets());
    let deck = sample_deck();
    let unique = sample_unique_card();

    let mut loader = MemoryImageLoader::new()
        .with_solid_png(
            hero_banner_url("ALT_CORE_B_LY_01_C", false, 0, &cdn),
            640,
            227,
            [20, 180, 220, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_04_C", "en", false, 0, &cdn),
            300,
            418,
            [200, 90, 120, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_04_R1", "en", false, 0, &cdn),
            300,
            418,
            [60, 130, 210, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_22_C", "en", false, 0, &cdn),
            300,
            418,
            [110, 70, 190, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_29_C", "en", false, 0, &cdn),
            300,
            418,
            [70, 160, 95, 255],
        );

    // Supply primary unique artwork URL
    let u_frame = select_unique_frame(&unique, "en");
    let u_urls = unique_art_urls(&unique.reference, u_frame.as_str(), 0, false, &cdn);
    loader.insert(u_urls[0].clone(), encode_solid_png(500, 700, [190, 110, 40, 255]));

    let unique_provider = MemoryUniqueProvider::new().with_unique(unique);

    let output = renderer
        .render_deck(
            &deck,
            "en",
            "https://alteredcore.org/pages/deck?id=01900000-0000-7000-8000-000000000042",
            &loader,
            Some(&unique_provider),
        )
        .await
        .expect("async render deck");

    assert!(output.complete, "all mock images & unique data were supplied");
    let decoded = assert_valid_2400x1260_jpeg(&output.jpeg);

    // Verify Lyra banner color (#782642) in top banner strip right of hero art (3x scale: hero max 372*3=1116)
    let banner_px = decoded.get_pixel(1350, 15).0;
    assert!(
        (banner_px[0] as i32 - 0x78).abs() <= 8
            && (banner_px[1] as i32 - 0x26).abs() <= 8
            && (banner_px[2] as i32 - 0x42).abs() <= 8,
        "expected darkened Lyra banner pixel near #782642, got {:?}",
        banner_px
    );

    // Verify hero art left edge is teal (~20, 180, 220), distinct from banner panel color
    let hero_left = decoded.get_pixel(15, 180).0;
    assert!(
        hero_left[2] > 180 && hero_left[0] < 60,
        "expected hero art color on left edge, got {:?}",
        hero_left
    );

    // Verify bottom-left card area margin is crisp white
    let white_bg = decoded.get_pixel(15, 1860).0;
    assert!(
        white_bg[0] > 245 && white_bg[1] > 245 && white_bg[2] > 245,
        "expected white card area background, got {:?}",
        white_bg
    );

    // Verify QR white border sits at top-right of banner (layout x = 1176-100 = 1076 -> 3x px 3228..3528, y = 22 -> px 66..366)
    let qr_quiet = decoded.get_pixel(3234, 72).0;
    assert!(
        qr_quiet[0] > 240 && qr_quiet[1] > 240 && qr_quiet[2] > 240,
        "expected white QR quiet zone at top-right banner, got {:?}",
        qr_quiet
    );
}

#[tokio::test]
async fn fallback_placeholder_and_english_card_fallback_and_cache_lifecycle() {
    let cdn = test_cdn();
    let renderer = Arc::new(DeckImageRenderer::from_arc(shared_repo_assets()));
    let deck = sample_deck();

    // 1. Offline / missing CDN produces valid 2400x1260 JPEG with complete == false
    let incomplete = renderer
        .render_deck(&deck, "fr", "", &NoopImageLoader, Some(&NoopUniqueProvider))
        .await
        .expect("placeholder render");
    assert!(!incomplete.complete);
    assert_valid_2400x1260_jpeg(&incomplete.jpeg);

    // 2. Non-English deck falls back to English card art cleanly
    let mut fr_fallback_loader = MemoryImageLoader::new()
        .with_solid_png(
            hero_banner_url("ALT_CORE_B_LY_01_C", false, 0, &cdn),
            640,
            227,
            [20, 180, 220, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_04_C", "en", false, 0, &cdn), // only in EN!
            300,
            418,
            [200, 90, 120, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_04_R1", "fr", false, 0, &cdn),
            300,
            418,
            [60, 130, 210, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_22_C", "fr", false, 0, &cdn),
            300,
            418,
            [110, 70, 190, 255],
        )
        .with_solid_png(
            card_image_url("ALT_CORE_B_LY_29_C", "fr", false, 0, &cdn),
            300,
            418,
            [70, 160, 95, 255],
        );

    let unique = sample_unique_card();
    let u_frame = select_unique_frame(&unique, "fr");
    let u_urls = unique_art_urls(&unique.reference, u_frame.as_str(), 0, false, &cdn);
    // Only supply 2nd-tier fallback artwork URL to test tiered fallback
    fr_fallback_loader.insert(
        u_urls.last().unwrap().clone(),
        encode_solid_png(500, 700, [190, 110, 40, 255]),
    );
    let provider = MemoryUniqueProvider::new().with_unique(unique);

    let tmp = TempDir::new().expect("tempdir");
    let cache = Arc::new(DeckImageCache::with_default_ttl(tmp.path()));

    // Incomplete render must NOT write to disk cache
    let inc_res = renderer
        .render_or_cached(deck_image::RenderOrCachedRequest {
            cache: &cache,
            deck: &deck,
            lang: "fr",
            site_url: "https://alteredcore.org",
            base_url: "",
            allow_cache: true,
            image_loader: &NoopImageLoader,
            unique_provider: Some(&NoopUniqueProvider),
        })
        .await
        .expect("incomplete cached call");
    assert!(!inc_res.complete);
    assert_eq!(0, std::fs::read_dir(tmp.path()).unwrap().count());

    // Complete render with FR->EN card fallback + 2nd-tier unique art writes to disk cache
    let first = renderer
        .render_or_cached(deck_image::RenderOrCachedRequest {
            cache: &cache,
            deck: &deck,
            lang: "fr",
            site_url: "https://alteredcore.org",
            base_url: "",
            allow_cache: true,
            image_loader: &fr_fallback_loader,
            unique_provider: Some(&provider),
        })
        .await
        .expect("complete cached call");
    assert!(first.complete);
    assert_valid_2400x1260_jpeg(&first.jpeg);

    // Second call hits disk cache even with NoopImageLoader and returns identical JPEG bytes!
    let cached_hit = renderer
        .render_or_cached(deck_image::RenderOrCachedRequest {
            cache: &cache,
            deck: &deck,
            lang: "fr",
            site_url: "https://alteredcore.org",
            base_url: "",
            allow_cache: true,
            image_loader: &NoopImageLoader,
            unique_provider: Some(&NoopUniqueProvider),
        })
        .await
        .expect("disk cache hit");
    assert!(cached_hit.complete);
    assert_eq!(first.jpeg, cached_hit.jpeg);

    // Private deck (allow_cache = false) never writes a new cache file
    let mut priv_deck = deck.clone();
    priv_deck.id = Some("01900000-0000-7000-8000-000000000099".to_owned());
    let priv_out = renderer
        .render_or_cached(deck_image::RenderOrCachedRequest {
            cache: &cache,
            deck: &priv_deck,
            lang: "fr",
            site_url: "https://alteredcore.org",
            base_url: "",
            allow_cache: false,
            image_loader: &fr_fallback_loader,
            unique_provider: Some(&provider),
        })
        .await
        .expect("private render");
    assert!(priv_out.complete);
    assert_eq!(0, cache.purge_deck("01900000-0000-7000-8000-000000000099"));

    // Concurrent requests for the same fresh deck version coalesce cleanly
    let mut deck_c = deck.clone();
    deck_c.id = Some("01900000-0000-7000-8000-0000000000c1".to_owned());
    let (r1, r2) = tokio::join!(
        renderer.render_or_cached(deck_image::RenderOrCachedRequest {
            cache: &cache,
            deck: &deck_c,
            lang: "fr",
            site_url: "https://alteredcore.org",
            base_url: "",
            allow_cache: true,
            image_loader: &fr_fallback_loader,
            unique_provider: Some(&provider),
        }),
        renderer.render_or_cached(deck_image::RenderOrCachedRequest {
            cache: &cache,
            deck: &deck_c,
            lang: "fr",
            site_url: "https://alteredcore.org",
            base_url: "",
            allow_cache: true,
            image_loader: &fr_fallback_loader,
            unique_provider: Some(&provider),
        }),
    );
    let r1 = r1.expect("concurrent render 1");
    let r2 = r2.expect("concurrent render 2");
    assert!(r1.complete && r2.complete);
    assert_eq!(r1.jpeg, r2.jpeg);
}

#[tokio::test]
async fn http_image_loader_enforces_content_type_no_redirect_and_ssrf() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let png_bytes = encode_solid_png(8, 8, [10, 200, 100, 255]);
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind loopback");
    let addr = listener.local_addr().unwrap();

    let png_clone = png_bytes.clone();
    let server = tokio::spawn(async move {
        for _ in 0..3 {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let png = png_clone.clone();
            tokio::spawn(async move {
                let mut buf = [0u8; 1024];
                let n = socket.read(&mut buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                if first_line.contains("GET /ok.png ") {
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        png.len()
                    );
                    let _ = socket.write_all(header.as_bytes()).await;
                    let _ = socket.write_all(&png).await;
                } else if first_line.contains("GET /redir ") {
                    let resp = "HTTP/1.1 302 Found\r\nLocation: /ok.png\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = socket.write_all(resp.as_bytes()).await;
                } else {
                    let body = b"<html>nope</html>";
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(resp.as_bytes()).await;
                    let _ = socket.write_all(body).await;
                }
            });
        }
    });

    let ok_url = format!("http://{addr}/ok.png");
    let redir_url = format!("http://{addr}/redir");
    let html_url = format!("http://{addr}/not-image");

    // 1. Default SSRF-enforcing loader refuses 127.0.0.1 without connecting
    let strict_loader = HttpImageLoader::with_defaults().expect("default loader");
    let blocked = strict_loader
        .fetch_images(std::slice::from_ref(&ok_url))
        .await;
    assert!(blocked.is_empty(), "SSRF protection must block loopback by default");

    // 2. Allowlisted loopback loader accepts image/png, refuses 302 redirect and text/html
    let local_loader = HttpImageLoader::new(HttpImageLoaderConfig {
        allowed_hosts: vec!["127.0.0.1".to_owned()],
        ..Default::default()
    })
    .expect("allowlisted loader");

    let got = local_loader
        .fetch_images(&[ok_url.clone(), redir_url.clone(), html_url.clone()])
        .await;
    assert_eq!(Some(&png_bytes), got.get(&ok_url));
    assert!(!got.contains_key(&redir_url), "redirects must not be followed (PFA-003)");
    assert!(!got.contains_key(&html_url), "non-image content-type must be rejected");

    let _ = server.await;
}

#[tokio::test]
async fn http_image_loader_blocks_private_dns_and_caps_chunked_images() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind loopback");
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let Ok((mut socket, _)) = listener.accept().await else {
            return;
        };
        let mut buf = [0u8; 1024];
        let _ = socket.read(&mut buf).await;
        let chunk = "X".repeat(256);
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n\
             {:x}\r\n{chunk}\r\n{:x}\r\n{chunk}\r\n0\r\n\r\n",
            chunk.len(),
            chunk.len()
        );
        let _ = socket.write_all(resp.as_bytes()).await;
    });

    // 1. Private DNS & mixed public+private rebinding must be blocked at connect time.
    let rebind_resolver = Arc::new(safe_http::StaticDnsResolver::new(vec![
        "93.184.216.34".parse().unwrap(),
        "127.0.0.1".parse().unwrap(),
    ]));
    let strict_loader =
        HttpImageLoader::with_resolver(HttpImageLoaderConfig::default(), rebind_resolver)
            .expect("loader with custom resolver");
    let blocked = strict_loader
        .fetch_images(&["http://rebind.example.test/a.png".to_owned()])
        .await;
    assert!(blocked.is_empty(), "mixed public+private DNS must be rejected");

    // 2. Oversized chunked image (no Content-Length) must be aborted once exceeding max_bytes.
    let capped_loader = HttpImageLoader::new(HttpImageLoaderConfig {
        allowed_hosts: vec!["127.0.0.1".to_owned()],
        max_bytes: 300,
        ..Default::default()
    })
    .expect("capped loader");
    let chunked_url = format!("http://{addr}/chunked.png");
    let got = capped_loader
        .fetch_images(std::slice::from_ref(&chunked_url))
        .await;
    assert!(got.is_empty(), "chunked response over max_bytes must be rejected");

    let _ = server.await;
}

fn assert_valid_2400x1260_jpeg(bytes: &[u8]) -> RgbaImage {
    assert!(bytes.len() > 1000, "JPEG output unexpectedly small: {} bytes", bytes.len());
    assert_eq!(&[0xFF, 0xD8], &bytes[..2], "missing JPEG SOI magic FF D8");
    assert_eq!(
        &[0xFF, 0xD9],
        &bytes[bytes.len() - 2..],
        "missing JPEG EOI magic FF D9"
    );
    let img = image::load_from_memory(bytes)
        .expect("JPEG must decode cleanly via image::load_from_memory")
        .to_rgba8();
    assert_eq!(OUTPUT_WIDTH, img.width(), "expected width 3600");
    assert_eq!(OUTPUT_HEIGHT, img.height(), "expected height 1890");
    img
}
