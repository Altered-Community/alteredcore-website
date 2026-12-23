use deck_image::{
    CardImageMeta, CardRef, Catalog, CdnConfig, DeckCardInput, DeckHeroInput, DeckInput,
    DeckStatsInput, card_image_url, collect_card_meta, hero_banner_url, hero_portrait_ref,
    is_unique_ref, parse_guest_deck, unique_art_urls,
};
use serde_json::json;
use std::path::Path;

fn test_cdn() -> CdnConfig {
    CdnConfig::new(
        "https://cdn.example.test",
        Some("https://community.example.test".to_owned()),
    )
}

#[test]
fn cdn_parity_matches_shared_fixtures() {
    let fixture_path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join("shared/card-renderer/src/cdn-parity.fixtures.json");
    assert!(
        fixture_path.is_file(),
        "expected shared parity fixture at {}",
        fixture_path.display()
    );

    let raw = std::fs::read_to_string(&fixture_path).expect("read parity fixture");
    let fixtures: serde_json::Value = serde_json::from_str(&raw).expect("parse parity fixture");

    let cdn = test_cdn();
    let sub = |tpl: &str| -> String {
        tpl.replace("{CDN}", cdn.official_base())
            .replace("{COMMUNITY_CDN}", cdn.community_base())
    };

    let card_cases = fixtures["cardImage"].as_array().expect("cardImage array");
    assert!(!card_cases.is_empty());
    for tc in card_cases {
        let label = tc["label"].as_str().unwrap_or("");
        let actual = card_image_url(
            tc["ref"].as_str().unwrap(),
            tc["locale"].as_str().unwrap(),
            tc["hasCommunityImages"].as_bool().unwrap_or(false),
            tc["imageVersion"].as_u64().unwrap_or(0) as u32,
            &cdn,
        );
        assert_eq!(sub(tc["expected"].as_str().unwrap()), actual, "cardImage: {label}");
    }

    let hero_cases = fixtures["heroPortrait"]
        .as_array()
        .expect("heroPortrait array");
    assert!(!hero_cases.is_empty());
    for tc in hero_cases {
        let label = tc["label"].as_str().unwrap_or("");
        let actual = hero_banner_url(
            tc["ref"].as_str().unwrap(),
            tc["hasCommunityImages"].as_bool().unwrap_or(false),
            tc["imageVersion"].as_u64().unwrap_or(0) as u32,
            &cdn,
        );
        assert_eq!(
            sub(tc["expected"].as_str().unwrap()),
            actual,
            "heroPortrait: {label}"
        );
    }

    let unique_cases = fixtures["uniqueArt"].as_array().expect("uniqueArt array");
    assert!(!unique_cases.is_empty());
    for tc in unique_cases {
        let label = tc["label"].as_str().unwrap_or("");
        let expected: Vec<String> = tc["expected"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| sub(v.as_str().unwrap()))
            .collect();
        let actual = unique_art_urls(
            tc["ref"].as_str().unwrap(),
            tc["frame"].as_str().unwrap(),
            tc["imageVersion"].as_u64().unwrap_or(0) as u32,
            tc["hasCommunityImages"].as_bool().unwrap_or(false),
            &cdn,
        );
        assert_eq!(expected, actual, "uniqueArt: {label}");
    }
}

#[test]
fn card_ref_and_url_security_checks() {
    let cdn = test_cdn();

    assert_eq!("", card_image_url("../../etc/passwd", "en", false, 0, &cdn));
    let over_long = format!("ALT_CORE_B_AX_{}_C", "1".repeat(80));
    assert_eq!("", card_image_url(&over_long, "en", false, 0, &cdn));

    // Unique card image URL maps to common version (_C)
    assert_eq!(
        "https://cdn.example.test/cards/fr/CORE/ALT_CORE_B_AX_05_C.webp",
        card_image_url("ALT_CORE_B_AX_05_U_42", "fr", false, 0, &cdn)
    );
    assert!(is_unique_ref("ALT_CORE_B_AX_05_U_42"));
    assert!(is_unique_ref("alt_core_b_ax_05_u_9"));
    assert!(!is_unique_ref("ALT_CORE_B_AX_05_U"));
    assert!(!is_unique_ref("ALT_CORE_B_AX_05_C"));

    let parsed = CardRef::parse("alt_core_p_ly_01_r").expect("valid ref");
    assert_eq!(parsed.faction, "LY");
    assert_eq!(parsed.normalized_rarity, "R1");
    assert_eq!(parsed.rarity_gem, "R");
    assert_eq!(parsed.family, "LY_01");
    assert_eq!(parsed.booster_ref, "ALT_CORE_B_LY_01_R");
    assert!(!parsed.is_unique());

    assert_eq!("ALT_DUSTER_A_AX_01_C", hero_portrait_ref("ALT_DUSTERCB_P_AX_01_C_042"));
    assert_eq!("ALT_CORE_B_AX_01_C", hero_portrait_ref("ALT_BISEOP_P_AX_01_C"));
}

#[test]
fn collect_card_meta_preserves_explicit_hero_and_card_entries() {
    let deck = DeckInput {
        stats: Some(DeckStatsInput {
            hero: Some(DeckHeroInput {
                reference: " alt_core_b_ax_01_c ".to_owned(),
                name: "Sierra".to_owned(),
                has_community_images: Some(true),
                image_version: Some(5),
            }),
        }),
        cards: vec![
            DeckCardInput {
                card_reference: "ALT_CORE_B_AX_01_C".to_owned(),
                card_type_reference: "HERO".to_owned(),
                quantity: 1,
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "  alt_alize_b_ly_39_c  ".to_owned(),
                has_community_images: Some(true),
                image_version: Some(4),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_ALIZE_B_LY_39_C".to_owned(),
                quantity: 2,
                ..Default::default()
            },
        ],
        ..Default::default()
    };

    let collected = collect_card_meta(&deck);
    assert_eq!(
        Some(&CardImageMeta {
            has_community_images: true,
            image_version: 5,
        }),
        collected.card_meta.get("ALT_CORE_B_AX_01_C")
    );
    assert!(collected.explicit_meta_refs.contains("ALT_CORE_B_AX_01_C"));
    assert_eq!(
        Some(&CardImageMeta {
            has_community_images: true,
            image_version: 4,
        }),
        collected.card_meta.get("ALT_ALIZE_B_LY_39_C")
    );
}

#[test]
fn parse_guest_deck_matches_php_validation_and_caps() {
    let catalog = Catalog::default();

    let payload = json!({
        "name": "  Mon deck  ",
        "format": "standard",
        "hero": {
            "reference": "ALT_CORE_B_AX_01_C",
            "name": { "fr": "Sierra", "en": "Sierra EN" },
            "hasCommunityImages": true,
            "imageVersion": 3
        },
        "cards": [
            {
                "cardReference": "ALT_CORE_B_AX_04_C",
                "quantity": 3,
                "name": { "fr": "Carte", "en": "Card" },
                "cardTypeReference": "CHARACTER",
                "mainCost": 2,
                "forestPower": "1",
                "hasCommunityImages": true,
                "imageVersion": 2
            },
            {
                "cardReference": "ALT_CORE_B_AX_05_U_42",
                "quantity": 1,
                "name": "Unique"
            },
            {
                "cardReference": "../../etc/passwd",
                "quantity": 1
            },
            {
                "cardReference": "ALT_CORE_B_AX_06_C",
                "quantity": 0
            }
        ]
    });

    let deck = parse_guest_deck(&payload, "fr", &catalog).expect("valid guest deck");
    assert_eq!("Mon deck", deck.name);
    assert_eq!("standard", deck.format);
    assert!(deck.id.is_none());
    let hero = deck.stats.as_ref().unwrap().hero.as_ref().unwrap();
    assert_eq!("ALT_CORE_B_AX_01_C", hero.reference);
    assert_eq!("Sierra", hero.name);
    assert_eq!(Some(true), hero.has_community_images);
    assert_eq!(Some(3), hero.image_version);

    assert_eq!(2, deck.cards.len());
    assert_eq!("Carte", deck.cards[0].name);
    assert_eq!(Some(1), deck.cards[0].forest_power);
    assert_eq!(None, deck.cards[0].recall_cost);
    assert_eq!(Some(true), deck.cards[0].has_community_images);
    assert_eq!(Some(2), deck.cards[0].image_version);
    assert_eq!("ALT_CORE_B_AX_05_U_42", deck.cards[1].card_reference);

    // Unknown format dropped to ""
    let unknown_fmt = parse_guest_deck(
        &json!({ "format": "nope", "hero": { "reference": "ALT_CORE_B_AX_01_C" } }),
        "en",
        &catalog,
    )
    .expect("hero-only guest deck");
    assert_eq!("", unknown_fmt.format);

    // Reject empty / invalid / oversized decks
    assert!(
        parse_guest_deck(&json!({ "cards": [{ "cardReference": "x", "quantity": 1 }] }), "en", &catalog)
            .is_none()
    );
    assert!(parse_guest_deck(&json!("nope"), "en", &catalog).is_none());

    // > 300 copies
    let big_cards: Vec<_> = (0..4)
        .map(|_| json!({ "cardReference": "ALT_CORE_B_AX_04_C", "quantity": 99 }))
        .collect();
    assert!(parse_guest_deck(&json!({ "cards": big_cards }), "en", &catalog).is_none());

    // > 80 char ref
    let over_long = format!("ALT_CORE_B_AX_{}_C", "1".repeat(80));
    assert!(
        parse_guest_deck(
            &json!({ "cards": [{ "cardReference": over_long, "quantity": 1 }] }),
            "en",
            &catalog
        )
        .is_none()
    );

    // > 80 distinct refs
    let too_many_refs: Vec<_> = (1..=81)
        .map(|i| json!({ "cardReference": format!("ALT_CORE_B_AX_{i}_C"), "quantity": 1 }))
        .collect();
    assert!(parse_guest_deck(&json!({ "cards": too_many_refs }), "en", &catalog).is_none());

    // > 20 distinct uniques
    let too_many_uniques: Vec<_> = (1..=21)
        .map(|i| json!({ "cardReference": format!("ALT_CORE_B_AX_04_U_{i}"), "quantity": 1 }))
        .collect();
    assert!(parse_guest_deck(&json!({ "cards": too_many_uniques }), "en", &catalog).is_none());
}
