//! Structured Deckfmt deck/group/card bitstream models.
//!
//! Direct decode-only port of `Models.php` / `Models.cs`.

use serde::{Deserialize, Serialize};

use crate::bitstream::BitstreamReader;
use crate::config::{DeckfmtConfig, DeckfmtTables};
use crate::error::DeckfmtError;

/// One decoded card reference and quantity, matching PHP's `{reference, quantity}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CardRefQty {
    pub reference: String,
    pub quantity: u32,
}

/// Decoding state threaded through nested set-group and card decoders.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DecodingContext {
    pub version: u32,
    pub set_code: Option<u32>,
}

impl DecodingContext {
    #[must_use]
    pub fn new(version: u32) -> Self {
        Self {
            version,
            set_code: None,
        }
    }
}

/// One card within a set-group.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EncodableCard {
    pub set_code: u32,
    pub product: Option<u32>,
    pub faction: u32,
    pub number_in_faction: u32,
    pub rarity: u32,
    pub unique_id: Option<u32>,
    pub version: u32,
}

impl EncodableCard {
    /// Decode one card record from `reader` using the active set-group `context`.
    pub fn decode(
        reader: &mut BitstreamReader<'_>,
        context: &DecodingContext,
        config: &DeckfmtConfig,
    ) -> Result<Self, DeckfmtError> {
        let set_code = context.set_code.ok_or(DeckfmtError::MissingSetCode)?;

        let product_bit = reader.read_bits(1)?;
        let product = if product_bit == 1 {
            None
        } else {
            let pid = reader.read_u32(2)?;
            if !config.has_product_id(pid) {
                return Err(DeckfmtError::InvalidProduct(pid));
            }
            Some(pid)
        };

        let faction = reader.read_u32(3)?;
        if faction == 0 {
            return Err(DeckfmtError::InvalidFaction(faction));
        }

        let set_info = config.set_by_id(set_code)?;
        let number_in_faction = reader.read_u32(usize::from(set_info.number_in_faction_bits))?;

        let rarity_bit_length = if set_info.legacy_rarity_bits { 2 } else { 3 };
        let rarity = reader.read_u32(rarity_bit_length)?;

        let unique_rarity_id = config.rarity_id("U")?;
        let has_instance_number = if config.instance_number_applies_to_all_rarities() {
            reader.read_bits(1)? == 1
        } else {
            rarity == unique_rarity_id
        };
        let unique_id = if has_instance_number {
            Some(reader.read_u32(16)?)
        } else {
            None
        };

        Ok(Self {
            set_code,
            product,
            faction,
            number_in_faction,
            rarity,
            unique_id,
            version: context.version,
        })
    }

    /// Reconstruct the canonical card reference string, e.g. `ALT_CORE_B_AX_01_C`.
    pub fn as_card_id(&self, config: &DeckfmtConfig) -> Result<String, DeckfmtError> {
        let set_info = config.set_by_id(self.set_code)?;
        let product_code = config.product_code(self.product)?;
        let faction_code = config.faction_code(self.faction)?;
        let rarity_code = config.rarity_code(self.rarity)?;

        let mut id = format!(
            "{}_{}_{}_{}_",
            set_info.effective_prefix(),
            set_info.code,
            product_code,
            faction_code
        );

        // Special case: CoreKS' NE_1 (Mana Convergence) does not use a 0 prefix,
        // unlike every other card on that set (and unlike Core's own NE_01).
        let is_coreks_mana_convergence = config.faction_id("NE").ok() == Some(self.faction)
            && config.set_by_code("COREKS").ok().map(|s| s.id) == Some(self.set_code);
        if self.number_in_faction < 10 && !is_coreks_mana_convergence {
            id.push('0');
        }
        id.push_str(&self.number_in_faction.to_string());

        id.push('_');
        id.push_str(rarity_code);

        if rarity_code == "U" {
            let uid = self
                .unique_id
                .ok_or(DeckfmtError::MissingUniqueInstanceNumber)?;
            id.push('_');
            id.push_str(&uid.to_string());
        } else if self.unique_id == Some(0) {
            // 0 is never a genuine serial (DUSTERCB-style numbers start at 1) --
            // it is the sentinel for the card catalog's "XXX" unnumbered template.
            id.push_str("_XXX");
        } else if let Some(uid) = self.unique_id {
            id.push('_');
            id.push_str(&format!("{uid:03}"));
        }

        Ok(id)
    }
}

/// One card + quantity line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EncodableCardQty {
    pub quantity: u32,
    pub card: EncodableCard,
}

impl EncodableCardQty {
    pub fn decode(
        reader: &mut BitstreamReader<'_>,
        context: &DecodingContext,
        config: &DeckfmtConfig,
    ) -> Result<Self, DeckfmtError> {
        let simple_qty = reader.read_u32(2)?;
        let quantity = if simple_qty > 0 {
            simple_qty
        } else {
            let extended = reader.read_u32(6)?;
            if extended == 0 { 0 } else { extended + 3 }
        };
        let card = EncodableCard::decode(reader, context, config)?;
        Ok(Self { quantity, card })
    }

    pub fn as_card_ref_qty(&self, config: &DeckfmtConfig) -> Result<CardRefQty, DeckfmtError> {
        Ok(CardRefQty {
            reference: self.card.as_card_id(config)?,
            quantity: self.quantity,
        })
    }
}

/// One set's worth of cards within a deck.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EncodableSetGroup {
    pub set_code: u32,
    pub card_qty: Vec<EncodableCardQty>,
}

impl EncodableSetGroup {
    pub fn decode(
        reader: &mut BitstreamReader<'_>,
        context: &mut DecodingContext,
        config: &DeckfmtConfig,
    ) -> Result<Self, DeckfmtError> {
        let set_code = reader.read_u32(8)?;
        if !config.has_set_id(set_code) {
            return Err(DeckfmtError::InvalidSetCode {
                id: set_code,
                offset: reader.offset(),
            });
        }

        context.set_code = Some(set_code);
        let card_ref_count = reader.read_u32(6)? as usize;
        let mut card_qty = Vec::with_capacity(card_ref_count);
        for _ in 0..card_ref_count {
            card_qty.push(EncodableCardQty::decode(reader, context, config)?);
        }
        context.set_code = None;

        Ok(Self { set_code, card_qty })
    }
}

/// A full decoded Deckfmt decklist blob.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EncodableDeck {
    pub version: u32,
    pub set_groups: Vec<EncodableSetGroup>,
}

impl EncodableDeck {
    pub fn decode(
        reader: &mut BitstreamReader<'_>,
        tables: &DeckfmtTables,
    ) -> Result<Self, DeckfmtError> {
        let version = reader.read_u32(4)?;
        let config = tables.for_version(version)?;

        let mut context = DecodingContext::new(version);
        let groups_count = reader.read_u32(8)? as usize;
        let mut set_groups = Vec::with_capacity(groups_count);
        for _ in 0..groups_count {
            set_groups.push(EncodableSetGroup::decode(reader, &mut context, config)?);
        }

        Ok(Self {
            version,
            set_groups,
        })
    }

    pub fn as_card_ref_qty(&self, tables: &DeckfmtTables) -> Result<Vec<CardRefQty>, DeckfmtError> {
        let config = tables.for_version(self.version)?;
        let total = self.set_groups.iter().map(|g| g.card_qty.len()).sum();
        let mut result = Vec::with_capacity(total);
        for group in &self.set_groups {
            for item in &group.card_qty {
                result.push(item.as_card_ref_qty(config)?);
            }
        }
        Ok(result)
    }
}
