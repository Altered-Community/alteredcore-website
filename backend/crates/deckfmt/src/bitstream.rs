//! Big-endian (network-order) arbitrary bit-width reader.
//!
//! Direct port of `BitstreamReader.php` / `BitstreamReader.cs`.

use crate::error::DeckfmtError;

/// Maximum number of bits that may be read in a single [`BitstreamReader::read_bits`] call.
pub const MAX_BIT_LENGTH: usize = 56;

/// Reads unsigned integers of arbitrary bit length (`0..=56`) from a byte buffer
/// in big-endian (MSB-first) bit order.
#[derive(Debug, Clone)]
pub struct BitstreamReader<'a> {
    buffer: &'a [u8],
    offset: usize,
    buffered_length: usize,
}

impl<'a> BitstreamReader<'a> {
    /// Create a new reader over `buffer` positioned at bit offset `0`.
    #[must_use]
    pub fn new(buffer: &'a [u8]) -> Self {
        Self {
            buffer,
            offset: 0,
            buffered_length: buffer.len().saturating_mul(8),
        }
    }

    /// Current bit offset from the start of the buffer.
    #[must_use]
    pub fn offset(&self) -> usize {
        self.offset
    }

    /// Number of unread bits remaining in the buffer.
    #[must_use]
    pub fn available(&self) -> usize {
        self.buffered_length.saturating_sub(self.offset)
    }

    /// Read an unsigned integer of `length` bits (`0..=56`).
    pub fn read_bits(&mut self, length: usize) -> Result<u64, DeckfmtError> {
        if length > MAX_BIT_LENGTH {
            return Err(DeckfmtError::InvalidBitLength(length));
        }
        let available = self.available();
        if available < length {
            return Err(DeckfmtError::NotEnoughBits {
                requested: length,
                available,
            });
        }

        let mut value: u64 = 0;
        let mut remaining = length;
        let mut offset = self.offset;

        while remaining > 0 {
            let byte_offset = offset / 8;
            let bit_offset = offset % 8;
            let current_byte = u64::from(self.buffer[byte_offset]);

            let bit_contribution = (8 - bit_offset).min(remaining);
            let mask = (1u64 << bit_contribution) - 1;
            let extracted = (current_byte >> (8 - bit_contribution - bit_offset)) & mask;

            value = (value << bit_contribution) | extracted;

            offset += bit_contribution;
            remaining -= bit_contribution;
        }

        self.offset = offset;
        Ok(value)
    }

    /// Convenience helper reading `length` bits (up to 32) as a `u32`.
    pub fn read_u32(&mut self, length: usize) -> Result<u32, DeckfmtError> {
        debug_assert!(length <= 32);
        let value = self.read_bits(length)?;
        u32::try_from(value).map_err(|_| DeckfmtError::InvalidBitLength(length))
    }
}

/// Big-endian bit writer used by unit tests to synthesize exact Deckfmt blobs.
#[cfg(test)]
#[derive(Debug, Default)]
pub(crate) struct BitstreamWriter {
    bytes: Vec<u8>,
    bit_len: usize,
}

#[cfg(test)]
impl BitstreamWriter {
    pub(crate) fn new() -> Self {
        Self::default()
    }

    pub(crate) fn write_bits(&mut self, value: u64, length: usize) {
        assert!(length <= MAX_BIT_LENGTH);
        for shift in (0..length).rev() {
            let bit = ((value >> shift) & 1) as u8;
            let byte_idx = self.bit_len / 8;
            let bit_idx = self.bit_len % 8;
            if bit_idx == 0 {
                self.bytes.push(0);
            }
            self.bytes[byte_idx] |= bit << (7 - bit_idx);
            self.bit_len += 1;
        }
    }

    pub(crate) fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_across_byte_boundaries() {
        // 0b1011_0100, 0b1100_1010
        let buf = [0b1011_0100u8, 0b1100_1010u8];
        let mut reader = BitstreamReader::new(&buf);
        assert_eq!(reader.offset(), 0);
        assert_eq!(reader.available(), 16);

        assert_eq!(reader.read_bits(0).unwrap(), 0);
        assert_eq!(reader.read_bits(3).unwrap(), 0b101);
        assert_eq!(reader.read_bits(7).unwrap(), 0b1010011);
        assert_eq!(reader.read_bits(6).unwrap(), 0b001010);
        assert_eq!(reader.offset(), 16);
        assert_eq!(reader.available(), 0);
    }

    #[test]
    fn enforces_max_bit_length_and_bounds() {
        let buf = [0u8; 16];
        let mut reader = BitstreamReader::new(&buf);
        assert_eq!(
            reader.read_bits(57),
            Err(DeckfmtError::InvalidBitLength(57))
        );
        assert_eq!(reader.read_bits(56).unwrap(), 0);

        let small = [0xFFu8];
        let mut r2 = BitstreamReader::new(&small);
        assert_eq!(
            r2.read_bits(9),
            Err(DeckfmtError::NotEnoughBits {
                requested: 9,
                available: 8,
            })
        );
    }
}
