//! Deckfmt binary bitstream decklist decoder and remote manifest/table loader.
//!
//! Decode-only Rust port of `alteredcore-website/features/tournaments/inc/Deckfmt/*`
//! (originally ported from `GameApi`'s `DeckfmtCodec`).
//!
//! # Quick Start
//!
//! For pure synchronous decoding against the embedded v1/v2 mapping tables:
//!
//! ```
//! let cards = deckfmt::decode_embedded("IBAg3gh24LwQ").unwrap();
//! assert_eq!(cards.len(), 3);
//! assert_eq!(cards[0].reference, "ALT_CORE_B_YZ_02_C");
//! assert_eq!(cards[0].quantity, 1);
//! ```
//!
//! For runtime-updated tables fetched from CardApi's `deckfmt/manifest.json`
//! (with async `RwLock` in-memory caching and optional atomic disk caching),
//! construct a [`DeckfmtDecoder`].

pub mod bitstream;
pub mod config;
pub mod error;
pub mod models;
pub mod remote;

pub use bitstream::BitstreamReader;
pub use config::{
    CodeEntry, DEFAULT_SET_PREFIX, DeckfmtConfig, DeckfmtTables, SetInfo, VersionTable,
    cannot_replace, is_valid_code, is_valid_table_json, validate_table,
};
pub use error::DeckfmtError;
pub use models::{
    CardRefQty, DecodingContext, EncodableCard, EncodableCardQty, EncodableDeck, EncodableSetGroup,
};
pub use remote::{
    DEFAULT_MANIFEST_URL, DEFAULT_REFRESH_INTERVAL, DeckfmtDecoder, Manifest, ManifestVersionEntry,
    RefreshOutcome, RemoteTablesConfig, TableCacheFile, is_valid_table_path,
};

use base64::Engine as _;
use base64::alphabet;
use base64::engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig};

const BASE64URL_ENGINE: GeneralPurpose = GeneralPurpose::new(
    &alphabet::URL_SAFE,
    GeneralPurposeConfig::new()
        .with_decode_padding_mode(DecodePaddingMode::Indifferent)
        .with_decode_allow_trailing_bits(true),
);

/// Decode a base64url Deckfmt blob into raw bytes, matching PHP `Deckfmt::base64UrlDecode`.
pub fn decode_base64url(encoded: &str) -> Result<Vec<u8>, DeckfmtError> {
    let trimmed = encoded.trim();
    if trimmed.is_empty() {
        return Err(DeckfmtError::EmptyDeck);
    }

    if trimmed.len() % 4 == 1 {
        return Err(DeckfmtError::InvalidBase64UrlLength);
    }

    BASE64URL_ENGINE
        .decode(trimmed)
        .map_err(|_| DeckfmtError::InvalidBase64UrlContent)
}

/// Decode a base64url Deckfmt blob using the supplied [`DeckfmtTables`].
pub fn decode_with_tables(
    encoded: &str,
    tables: &DeckfmtTables,
) -> Result<Vec<CardRefQty>, DeckfmtError> {
    let deck = decode_deck_with_tables(encoded, tables)?;
    deck.as_card_ref_qty(tables)
}

/// Decode a base64url Deckfmt blob into the structured [`EncodableDeck`] using `tables`.
pub fn decode_deck_with_tables(
    encoded: &str,
    tables: &DeckfmtTables,
) -> Result<EncodableDeck, DeckfmtError> {
    let bytes = decode_base64url(encoded)?;
    let mut reader = BitstreamReader::new(&bytes);
    EncodableDeck::decode(&mut reader, tables)
}

/// Decode a base64url Deckfmt blob using only the compiled-in embedded mapping tables.
pub fn decode_embedded(encoded: &str) -> Result<Vec<CardRefQty>, DeckfmtError> {
    let tables = DeckfmtTables::embedded();
    decode_with_tables(encoded, &tables)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bitstream::BitstreamWriter;

    fn refs(blob: &str) -> Vec<String> {
        decode_embedded(blob)
            .expect("valid blob should decode")
            .into_iter()
            .map(|c| format!("{} {}", c.quantity, c.reference))
            .collect()
    }

    #[test]
    fn php_test_vectors_match_byte_for_byte() {
        let tables = DeckfmtTables::embedded();
        assert_eq!(tables.latest_version(), Some(2));

        let core = vec![
            "1 ALT_CORE_B_YZ_02_C".to_string(),
            "3 ALT_CORE_B_LY_28_C".to_string(),
            "2 ALT_CORE_B_NE_01_C".to_string(),
        ];
        assert_eq!(refs("IBAg3gh24LwQ"), core, "v2 CORE blob decodes");
        assert_eq!(refs("EBAg3gh24LwQ"), core, "v1 CORE blob still decodes");

        // MUSUBI: 5 bits in v1 (max 31), 7 bits in v2 (cards go up to 74).
        assert_eq!(
            refs("EBEQWzAA"),
            vec!["1 ALT_MUSUBI_B_LY_06_C".to_string()],
            "v1 MUSUBI blob keeps its 5-bit number"
        );
        assert_eq!(
            refs("IBEQWpRA"),
            vec!["1 ALT_MUSUBI_B_BR_74_R1".to_string()],
            "v2 MUSUBI_74 decodes"
        );

        assert_eq!(
            refs("IBFAVbSA"),
            vec!["1 ALT_EOLETOP_A_YZ_105_C".to_string()],
            "v2 EOLETOP (set id 20) decodes"
        );
        assert_eq!(
            tables.for_version(2).unwrap().set_by_id(21).unwrap().code,
            "EOLEOP"
        );
    }

    #[test]
    fn handles_empty_whitespace_and_invalid_base64url() {
        assert_eq!(decode_embedded(""), Err(DeckfmtError::EmptyDeck));
        assert_eq!(decode_embedded("   \t\n "), Err(DeckfmtError::EmptyDeck));
        assert_eq!(
            decode_embedded("A"),
            Err(DeckfmtError::InvalidBase64UrlLength)
        );
        assert_eq!(
            decode_embedded("AAAAA"),
            Err(DeckfmtError::InvalidBase64UrlLength)
        );
        assert_eq!(
            decode_embedded("!!!!"),
            Err(DeckfmtError::InvalidBase64UrlContent)
        );
        // Leading/trailing whitespace is trimmed just like PHP Deckfmt::decode.
        assert_eq!(
            refs("  IBEQWpRA \n"),
            vec!["1 ALT_MUSUBI_B_BR_74_R1".to_string()]
        );

        // Unpadded base64url (len % 4 == 2 and % 4 == 3) and `-` / `_` alphabet chars.
        assert_eq!(decode_base64url("-_8").unwrap(), vec![0xFB, 0xFF]);
        assert_eq!(decode_base64url("-_").unwrap(), vec![0xFB]);
        assert_eq!(decode_base64url("-_==").unwrap(), vec![0xFB]);
    }

    #[tokio::test]
    async fn offline_decoder_decodes_embedded_vectors() {
        let decoder = DeckfmtDecoder::offline();
        let cards = decoder.decode("IBFAVbSA").await.unwrap();
        assert_eq!(
            cards,
            vec![CardRefQty {
                reference: "ALT_EOLETOP_A_YZ_105_C".to_string(),
                quantity: 1,
            }]
        );
    }

    #[test]
    fn decodes_unique_unnumbered_serial_extended_qty_and_coreks_mana_convergence() {
        let mut w = BitstreamWriter::new();
        // Version 2
        w.write_bits(2, 4);
        // 2 set groups
        w.write_bits(2, 8);

        // Group 1: COREKS (id 1, 6 bits, legacyRarityBits = true) with 2 cards
        w.write_bits(1, 8);
        w.write_bits(2, 6);

        // Card 1: qty 0 (simple=0, ext=0), Booster (bit=1), NE (7), num=1, C (0, 2b), no inst (0)
        // COREKS NE_1 omits leading zero!
        w.write_bits(0, 2);
        w.write_bits(0, 6);
        w.write_bits(1, 1);
        w.write_bits(7, 3);
        w.write_bits(1, 6);
        w.write_bits(0, 2);
        w.write_bits(0, 1);

        // Card 2: qty 5 (simple=0, ext=2 -> 2+3=5), Promo P (bit=0, pid=1), AX (1), num=9, U (3, 2b), inst=1, unique_id=4205
        w.write_bits(0, 2);
        w.write_bits(2, 6);
        w.write_bits(0, 1);
        w.write_bits(1, 2);
        w.write_bits(1, 3);
        w.write_bits(9, 6);
        w.write_bits(3, 2);
        w.write_bits(1, 1);
        w.write_bits(4205, 16);

        // Group 2: DUSTERCB (id 11, 7 bits, legacyRarityBits = false -> 3-bit rarity) with 3 cards
        w.write_bits(11, 8);
        w.write_bits(3, 6);

        // Card 3: qty 1, Booster, OR (5), num=12, E (4, 3b), inst=1, unique_id=0 -> _XXX sentinel
        w.write_bits(1, 2);
        w.write_bits(1, 1);
        w.write_bits(5, 3);
        w.write_bits(12, 7);
        w.write_bits(4, 3);
        w.write_bits(1, 1);
        w.write_bits(0, 16);

        // Card 4: qty 2, Product A (bit=0, pid=2), MU (4), num=3, R2 (2, 3b), inst=1, unique_id=7 -> _007
        w.write_bits(2, 2);
        w.write_bits(0, 1);
        w.write_bits(2, 2);
        w.write_bits(4, 3);
        w.write_bits(3, 7);
        w.write_bits(2, 3);
        w.write_bits(1, 1);
        w.write_bits(7, 16);

        // Card 5: qty 66 (simple=0, ext=63 -> 63+3=66), Booster, BR (2), num=10, C (0, 3b), inst=1, unique_id=1234 -> _1234
        w.write_bits(0, 2);
        w.write_bits(63, 6);
        w.write_bits(1, 1);
        w.write_bits(2, 3);
        w.write_bits(10, 7);
        w.write_bits(0, 3);
        w.write_bits(1, 1);
        w.write_bits(1234, 16);

        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        assert_eq!(
            refs(&blob),
            vec![
                "0 ALT_COREKS_B_NE_1_C".to_string(),
                "5 ALT_COREKS_P_AX_09_U_4205".to_string(),
                "1 ALT_DUSTERCB_B_OR_12_E_XXX".to_string(),
                "2 ALT_DUSTERCB_A_MU_03_R2_007".to_string(),
                "66 ALT_DUSTERCB_B_BR_10_C_1234".to_string(),
            ]
        );
    }

    #[test]
    fn decodes_fan_prefix_set_when_present_in_tables() {
        let mut tables = DeckfmtTables::embedded();
        let mut v2 = tables.version_table(2).unwrap().clone();
        v2.revision = 2;
        v2.sets.push(SetInfo {
            id: 250,
            code: "ZZFAN".to_string(),
            number_in_faction_bits: 7,
            legacy_rarity_bits: false,
            prefix: Some("FAN".to_string()),
        });
        tables = tables.apply([v2]);

        let mut w = BitstreamWriter::new();
        w.write_bits(2, 4);
        w.write_bits(1, 8);
        w.write_bits(250, 8);
        w.write_bits(1, 6);
        // 1 FAN_ZZFAN_A_AX_04_R2
        w.write_bits(1, 2);
        w.write_bits(0, 1);
        w.write_bits(2, 2);
        w.write_bits(1, 3);
        w.write_bits(4, 7);
        w.write_bits(2, 3);
        w.write_bits(0, 1);

        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        let cards = decode_with_tables(&blob, &tables).unwrap();
        assert_eq!(
            cards,
            vec![CardRefQty {
                reference: "FAN_ZZFAN_A_AX_04_R2".to_string(),
                quantity: 1,
            }]
        );
    }

    #[test]
    fn rejects_unique_without_instance_number_and_invalid_ids() {
        // Unique card missing instance number flag
        let mut w = BitstreamWriter::new();
        w.write_bits(2, 4);
        w.write_bits(1, 8);
        w.write_bits(2, 8); // CORE
        w.write_bits(1, 6);
        w.write_bits(1, 2); // qty 1
        w.write_bits(1, 1); // booster
        w.write_bits(1, 3); // AX
        w.write_bits(1, 6); // 01
        w.write_bits(3, 2); // U
        w.write_bits(0, 1); // has_instance_number = false!
        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        assert_eq!(
            decode_embedded(&blob),
            Err(DeckfmtError::MissingUniqueInstanceNumber)
        );

        // Unknown version 15
        let mut w = BitstreamWriter::new();
        w.write_bits(15, 4);
        w.write_bits(0, 8);
        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        assert_eq!(decode_embedded(&blob), Err(DeckfmtError::InvalidVersion(15)));

        // Unknown set id 200
        let mut w = BitstreamWriter::new();
        w.write_bits(2, 4);
        w.write_bits(1, 8);
        w.write_bits(200, 8);
        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        assert!(matches!(
            decode_embedded(&blob),
            Err(DeckfmtError::InvalidSetCode { id: 200, .. })
        ));

        // Invalid faction 0
        let mut w = BitstreamWriter::new();
        w.write_bits(2, 4);
        w.write_bits(1, 8);
        w.write_bits(2, 8);
        w.write_bits(1, 6);
        w.write_bits(1, 2);
        w.write_bits(1, 1); // booster
        w.write_bits(0, 3); // faction 0!
        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        assert_eq!(decode_embedded(&blob), Err(DeckfmtError::InvalidFaction(0)));

        // Invalid product 3
        let mut w = BitstreamWriter::new();
        w.write_bits(2, 4);
        w.write_bits(1, 8);
        w.write_bits(2, 8);
        w.write_bits(1, 6);
        w.write_bits(1, 2);
        w.write_bits(0, 1); // non-booster
        w.write_bits(3, 2); // product 3 (only 1=P, 2=A exist)
        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        assert_eq!(decode_embedded(&blob), Err(DeckfmtError::InvalidProduct(3)));
    }

    #[test]
    fn decodes_version_with_instance_number_only_for_uniques() {
        let mut tables = DeckfmtTables::embedded();
        let mut v3 = tables.version_table(2).unwrap().clone();
        v3.version = 3;
        v3.revision = 1;
        v3.instance_number_applies_to_all_rarities = false;
        tables = tables.apply([v3]);

        let mut w = BitstreamWriter::new();
        w.write_bits(3, 4); // v3
        w.write_bits(1, 8); // 1 group
        w.write_bits(2, 8); // CORE
        w.write_bits(2, 6); // 2 cards

        // Common card: no instance-number flag bit read at all!
        w.write_bits(3, 2); // qty 3
        w.write_bits(1, 1); // booster
        w.write_bits(1, 3); // AX
        w.write_bits(5, 6); // 05
        w.write_bits(0, 2); // C

        // Unique card: no flag bit, reads 16-bit unique id directly!
        w.write_bits(1, 2); // qty 1
        w.write_bits(1, 1); // booster
        w.write_bits(2, 3); // BR
        w.write_bits(12, 6); // 12
        w.write_bits(3, 2); // U
        w.write_bits(999, 16);

        let blob = BASE64URL_ENGINE.encode(w.into_bytes());
        let cards = decode_with_tables(&blob, &tables).unwrap();
        assert_eq!(
            cards,
            vec![
                CardRefQty {
                    reference: "ALT_CORE_B_AX_05_C".to_string(),
                    quantity: 3,
                },
                CardRefQty {
                    reference: "ALT_CORE_B_BR_12_U_999".to_string(),
                    quantity: 1,
                },
            ]
        );
    }
}
