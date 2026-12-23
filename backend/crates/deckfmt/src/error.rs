//! Error types for Deckfmt decoding and configuration lookups.

use thiserror::Error;

/// Errors raised while decoding a Deckfmt blob or resolving mapping table IDs.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum DeckfmtError {
    #[error("Empty deck string.")]
    EmptyDeck,

    #[error("Invalid base64url length.")]
    InvalidBase64UrlLength,

    #[error("Invalid base64url content.")]
    InvalidBase64UrlContent,

    #[error("Invalid bit length requested ({0})")]
    InvalidBitLength(usize),

    #[error("Not enough bits available (requested={requested}, available={available})")]
    NotEnoughBits { requested: usize, available: usize },

    #[error("Invalid version ({0})")]
    InvalidVersion(u32),

    #[error("Tried to decode card without SetCode in context")]
    MissingSetCode,

    #[error("Invalid SetCode ID ({id}) @offset={offset}")]
    InvalidSetCode { id: u32, offset: usize },

    #[error("Invalid SetCode ID ({0})")]
    UnknownSetId(u32),

    #[error("Unrecognized set code: {0}")]
    UnknownSetCode(String),

    #[error("Invalid product ID ({0})")]
    InvalidProduct(u32),

    #[error("Unrecognized product: {0}")]
    UnknownProductCode(String),

    #[error("Invalid faction ID ({0})")]
    InvalidFaction(u32),

    #[error("Unrecognized faction: {0}")]
    UnknownFactionCode(String),

    #[error("Invalid rarity: {0}")]
    InvalidRarity(u32),

    #[error("Unrecognized rarity: {0}")]
    UnknownRarityCode(String),

    #[error("Unique card is missing its instance number")]
    MissingUniqueInstanceNumber,
}
