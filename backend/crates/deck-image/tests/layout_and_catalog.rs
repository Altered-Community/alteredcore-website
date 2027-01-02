use deck_image::{
    BiomePower, Catalog, DeckCardInput, DeckHeroInput, DeckInput, DeckLegacyUser, DeckOwner,
    DeckStatsInput, SectionSpec, build_stacks, compute_layout, compute_stats,
    compute_uniques_split, deck_preview_author, deck_preview_by_line, deck_preview_colors,
    deck_preview_description, deck_preview_lang, deck_preview_meta, deck_preview_valid_id,
    deck_preview_version, fit_title, type_group, word_splits,
};
use std::path::Path;

#[test]
fn catalog_loads_repo_altered_json_and_matches_defaults() {
    let json_path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join("features/cards/data/altered.json");
    let loaded = Catalog::from_altered_json_file(&json_path).expect("load altered.json");
    let defaults = Catalog::default();

    for faction in ["AX", "BR", "LY", "MU", "OR", "YZ"] {
        assert_eq!(
            defaults.factions[faction].color, loaded.factions[faction].color,
            "faction color parity for {faction}"
        );
    }

    // BOM-prefixed JSON parsing
    let bom_json = format!("\u{feff}{}", std::fs::read_to_string(&json_path).unwrap());
    let from_bom = Catalog::from_altered_json_str(&bom_json).expect("BOM-safe parse");
    assert_eq!("#cf4171", from_bom.factions["LY"].color);
}

#[test]
fn preview_metadata_colors_author_and_version_parity() {
    let catalog = Catalog::default();
    let deck = DeckInput {
        id: Some("01900000-0000-7000-8000-00000000000a".to_owned()),
        name: "  Lyra Tempo  ".to_owned(),
        format: "frontier".to_owned(),
        is_public: true,
        updated_at: Some("2026-01-15T12:00:00Z".to_owned()),
        created_at: Some("2026-01-01T00:00:00Z".to_owned()),
        owner: Some(DeckOwner {
            pseudo: Some("  Alice  ".to_owned()),
        }),
        user: Some(DeckLegacyUser {
            username: Some("LegacyBob".to_owned()),
        }),
        stats: Some(DeckStatsInput {
            hero: Some(DeckHeroInput {
                reference: "ALT_CORE_B_LY_01_C".to_owned(),
                name: "Nevenka & Blotch".to_owned(),
                ..Default::default()
            }),
        }),
        cards: Vec::new(),
    };

    assert_eq!("fr", deck_preview_lang("fr"));
    assert_eq!("en", deck_preview_lang("jp"));
    assert!(deck_preview_valid_id("01900000-0000-7000-8000-00000000000a"));
    assert!(!deck_preview_valid_id("*"));
    assert!(!deck_preview_valid_id("not-a-uuid"));

    // Colors: Lyra #cf4171 -> darkened * 0.58 => (207*0.58=120=0x78, 65*0.58=38=0x26, 113*0.58=66=0x42)
    let (accent, panel) = deck_preview_colors(&deck, &catalog);
    assert_eq!("#cf4171", accent);
    assert_eq!("#782642", panel);

    assert_eq!(Some("Alice".to_owned()), deck_preview_author(&deck));
    assert_eq!(Some("par Alice".to_owned()), deck_preview_by_line(&deck, "fr"));
    assert_eq!(Some("by Alice".to_owned()), deck_preview_by_line(&deck, "en"));
    assert_eq!(
        "Nevenka & Blotch · Frontier",
        deck_preview_description(&deck, "en", &catalog)
    );

    let ver = deck_preview_version(&deck);
    assert_eq!(10, ver.len());
    assert!(ver.bytes().all(|b| b.is_ascii_hexdigit()));

    let meta = deck_preview_meta(&deck, "fr", "", &catalog);
    assert_eq!("Lyra Tempo", meta.title);
    assert_eq!(Some("Nevenka & Blotch · Frontier".to_owned()), meta.description);
    assert_eq!(Some("#cf4171".to_owned()), meta.theme_color);
    assert_eq!(
        Some(format!(
            "/api/cards/deck-image?id=01900000-0000-7000-8000-00000000000a&lang=fr&v={ver}"
        )),
        meta.image
    );
    assert_eq!(
        Some("/api/cards/deck-oembed?id=01900000-0000-7000-8000-00000000000a&lang=fr".to_owned()),
        meta.oembed
    );

    // Private deck hides preview metadata
    let mut priv_deck = deck.clone();
    priv_deck.is_public = false;
    let priv_meta = deck_preview_meta(&priv_deck, "fr", "", &catalog);
    assert_eq!("Lyra Tempo", priv_meta.title);
    assert!(priv_meta.image.is_none());
    assert!(priv_meta.theme_color.is_none());
    assert!(priv_meta.oembed.is_none());
}

#[test]
fn stacks_grouping_sorting_and_stats_calculation() {
    let deck = DeckInput {
        cards: vec![
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_01_C".to_owned(),
                quantity: 1,
                name: "Nevenka".to_owned(),
                card_type_reference: "HERO".to_owned(),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_10_R1".to_owned(),
                quantity: 1,
                name: "Esmeralda".to_owned(),
                card_type_reference: "CHARACTER".to_owned(),
                main_cost: Some(3),
                recall_cost: Some(2),
                ocean_power: Some(3),
                mountain_power: Some(2),
                forest_power: Some(1),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_10_C".to_owned(),
                quantity: 2,
                name: "esmeralda".to_owned(), // case-insensitive merge
                card_type_reference: "CHARACTER".to_owned(),
                main_cost: Some(3),
                recall_cost: Some(3),
                ocean_power: Some(2),
                mountain_power: Some(2),
                forest_power: Some(1),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_10_U_77".to_owned(),
                quantity: 1,
                name: "Esmeralda".to_owned(),
                card_type_reference: "CHARACTER".to_owned(),
                main_cost: Some(2),
                recall_cost: Some(2),
                ocean_power: Some(4),
                mountain_power: Some(1),
                forest_power: Some(0),
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_25_C".to_owned(),
                quantity: 2,
                name: "A Capella Training".to_owned(),
                card_type_reference: "SPELL".to_owned(),
                main_cost: Some(8), // clamps to 7+
                recall_cost: Some(0), // enables 0 bucket
                ..Default::default()
            },
            DeckCardInput {
                card_reference: "ALT_CORE_B_LY_30_C".to_owned(),
                quantity: 1,
                name: "Ouroboros".to_owned(),
                card_type_reference: "LANDMARK_PERMANENT".to_owned(),
                main_cost: Some(4),
                recall_cost: Some(4),
                ..Default::default()
            },
        ],
        ..Default::default()
    };

    assert_eq!(0, type_group("CHARACTER"));
    assert_eq!(1, type_group("SPELL"));
    assert_eq!(2, type_group("LANDMARK_PERMANENT"));
    assert_eq!(2, type_group("EXPEDITION_PERMANENT"));
    assert_eq!(3, type_group("TOKEN"));

    let stacks = build_stacks(&deck);
    // 4 stacks: Esmeralda Unique (cost 2), Esmeralda merged C+C+R1 (cost 3), Spell (cost 8), Permanent (cost 4)
    assert_eq!(4, stacks.len());
    assert!(stacks[0].unique);
    assert_eq!(vec!["ALT_CORE_B_LY_10_U_77"], stacks[0].refs);

    // Merged stack has Common before Rare so Rare sits on top!
    assert!(!stacks[1].unique);
    assert_eq!(
        vec![
            "ALT_CORE_B_LY_10_C",
            "ALT_CORE_B_LY_10_C",
            "ALT_CORE_B_LY_10_R1"
        ],
        stacks[1].refs
    );
    assert_eq!(1, stacks[2].group); // SPELL
    assert_eq!(2, stacks[3].group); // PERMANENT

    let stats = compute_stats(&deck);
    assert_eq!([4, 2, 1, 0], stats.types);
    assert_eq!([5, 1, 0, 1], stats.rarities);
    assert_eq!(
        Some(BiomePower {
            ocean: 11,
            mountain: 7,
            forest: 3,
        }),
        stats.power
    );
    // Cost 0 used by Spell recallCost -> 8 buckets (0..=7+)
    assert_eq!(8, stats.curve.len());
    assert_eq!("0", stats.curve[0].label);
    assert_eq!(2, stats.curve[0].reserve);
    assert_eq!("7+", stats.curve[7].label);
    assert_eq!(2, stats.curve[7].hand);
}

#[test]
fn layout_clamping_uniques_split_and_balanced_title_splits() {
    // PFA-009: overcrowded box clamps w/h >= 1
    let crowded = vec![SectionSpec { count: 100, min_w: 120.0 }; 4];
    let layout = compute_layout(&crowded, 10, 100, 80);
    assert!(layout.w >= 1 && layout.h >= 1 && layout.off >= 1);

    // Typical deck with Uniques gives Uniques larger width than regular cards
    let normal = vec![
        SectionSpec { count: 10, min_w: 110.0 },
        SectionSpec { count: 4, min_w: 80.0 },
    ];
    let uniq = SectionSpec { count: 3, min_w: 90.0 };
    let (uw, g1, g2) = compute_uniques_split(&normal, uniq, 3, 1152, 438, 36);
    assert!((120..=1152 - 300).contains(&uw));
    assert!(g2.w > g1.w, "expected unique cards ({}) wider than normal ({})", g2.w, g1.w);

    // WPF-024#1: 60-word 3-line splits bounded to <= 9 candidates and preserve all words
    let sixty: Vec<&str> = vec!["word"; 60];
    let splits = word_splits(&sixty, 3);
    assert!(!splits.is_empty() && splits.len() <= 9);
    assert_eq!(sixty.join(" "), splits[0].join(" "));

    // Title avoids leading separator on line 2
    let (size, lines) = fit_title("LYRA TEMPO · SEASON 4 EDITION", 240.0, |px, s| {
        px * 0.58 * s.chars().count() as f64
    });
    assert!(size >= 8);
    if lines.len() > 1 {
        assert!(!lines[1].starts_with('·'));
    }
}

#[test]
fn deck_input_deserializes_explicit_null_deckapi_fields() {
    let catalog = Catalog::default();
    let payload = serde_json::json!({
        "id": "01960000-0000-7000-8000-000000000099",
        "name": "Formatless Deck",
        "format": null,
        "isPublic": true,
        "user": [],
        "createdAt": "2026-06-01T12:00:00+00:00",
        "updatedAt": null,
        "owner": { "pseudo": "Alice" },
        "stats": {
            "totalCards": 3,
            "hero": {
                "reference": "ALT_CORE_B_LY_01_C",
                "name": null
            }
        },
        "cards": [
            {
                "cardReference": "ALT_CORE_B_LY_10_C",
                "quantity": 3,
                "name": null,
                "cardTypeReference": null,
                "mainCost": null,
                "recallCost": null,
                "oceanPower": null,
                "mountainPower": null,
                "forestPower": null
            }
        ]
    });

    let deck: DeckInput = serde_json::from_value(payload).expect("DeckInput must accept explicit nulls");
    assert_eq!(deck.format, "");
    assert_eq!(deck.name, "Formatless Deck");
    assert_eq!(deck_preview_author(&deck).as_deref(), Some("Alice"));
    assert_eq!(deck_preview_by_line(&deck, "en").as_deref(), Some("by Alice"));
    assert_eq!(deck_preview_description(&deck, "en", &catalog), "");
    assert_eq!(deck.cards.len(), 1);
    assert_eq!(deck.cards[0].name, "");
    assert_eq!(deck.cards[0].card_type_reference, "");

    let stacks = build_stacks(&deck);
    assert_eq!(stacks.len(), 1);
    assert_eq!(stacks[0].name, "ALT_CORE_B_LY_10_C");

    let stats = compute_stats(&deck);
    assert_eq!(stats.types, [0, 0, 0, 3]);
    assert_eq!(stats.rarities, [3, 0, 0, 0]);

    // Explicit `"cards": null` and empty `updatedAt: ""` also normalize cleanly
    let null_cards: DeckInput = serde_json::from_value(serde_json::json!({
        "id": "01960000-0000-7000-8000-000000000098",
        "name": null,
        "format": null,
        "isPublic": null,
        "updatedAt": "",
        "createdAt": "2026-06-01T12:00:00+00:00",
        "cards": null
    }))
    .expect("null cards/name/isPublic must deserialize to defaults");
    assert_eq!(null_cards.name, "");
    assert_eq!(null_cards.format, "");
    assert!(!null_cards.is_public);
    assert!(null_cards.cards.is_empty());
    assert_eq!(deck_preview_version(&null_cards), deck_preview_version(&deck));

    // UniqueCardData explicit null fields also deserialize cleanly
    let unique: deck_image::UniqueCardData = serde_json::from_value(serde_json::json!({
        "reference": "ALT_CORE_B_LY_10_U_1",
        "name": null,
        "faction": { "code": null },
        "cardType": { "name": null },
        "cardSubTypes": null,
        "set": { "code": null },
        "artists": null
    }))
    .expect("UniqueCardData must accept explicit nulls");
    assert_eq!(unique.name.resolve("en"), "");
    assert!(unique.card_sub_types.is_empty());
    assert!(unique.artists.is_empty());
}
