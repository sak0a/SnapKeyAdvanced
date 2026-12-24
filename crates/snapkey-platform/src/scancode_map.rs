//! Codec for the `Scancode Map` registry value.
//!
//! Layout, all little-endian: `u32` version (0), `u32` flags (0), `u32` entry count including
//! the terminator, then per entry `u16 to`, `u16 from`, and a zero `u32` terminator.

use std::cmp::Ordering;
use std::fmt;

use crate::remap::canonical_scancode;
use crate::PlatformError;

const HEADER_LEN: usize = 12;
const ENTRY_LEN: usize = 4;

/// Why a `Scancode Map` value could not be decoded.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum ScancodeMapError {
    /// Shorter than its header, or than the entry count requires.
    Truncated,
    /// Version or flags are not zero.
    UnsupportedHeader,
    /// Bytes follow the terminator.
    TrailingData,
    /// The last counted entry is not the zero terminator, or the count is zero.
    MissingTerminator,
    /// A zero entry appears before the end.
    UnexpectedTerminator,
}

impl fmt::Display for ScancodeMapError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Self::Truncated => "data is truncated",
            Self::UnsupportedHeader => "unsupported version or flags",
            Self::TrailingData => "unexpected data after the terminator",
            Self::MissingTerminator => "the terminator is missing",
            Self::UnexpectedTerminator => "terminator before the last entry",
        })
    }
}

impl std::error::Error for ScancodeMapError {}

/// Encodes `(from, to)` pairs as a `Scancode Map` value. `to == 0` disables a key.
///
/// The pairs are encoded verbatim, without validation. An empty slice gives a valid map
/// without mappings.
pub fn encode_scancode_map(pairs: &[(u16, u16)]) -> Vec<u8> {
    let count = u32::try_from(pairs.len() + 1).expect("too many scancode mappings");
    let mut out = Vec::with_capacity(HEADER_LEN + (pairs.len() + 1) * ENTRY_LEN);
    out.extend_from_slice(&[0; 8]);
    out.extend_from_slice(&count.to_le_bytes());
    for (from, to) in pairs {
        out.extend_from_slice(&to.to_le_bytes());
        out.extend_from_slice(&from.to_le_bytes());
    }
    out.extend_from_slice(&[0; ENTRY_LEN]);
    out
}

/// Decodes a `Scancode Map` value into `(from, to)` pairs, in stored order.
pub fn decode_scancode_map(bytes: &[u8]) -> Result<Vec<(u16, u16)>, ScancodeMapError> {
    if bytes.len() < HEADER_LEN {
        return Err(ScancodeMapError::Truncated);
    }
    let (header, body) = bytes.split_at(HEADER_LEN);
    if header[..8].iter().any(|b| *b != 0) {
        return Err(ScancodeMapError::UnsupportedHeader);
    }
    let count = u32::from_le_bytes([header[8], header[9], header[10], header[11]]);
    if count == 0 {
        return Err(ScancodeMapError::MissingTerminator);
    }
    // u64 so that a hostile count cannot overflow on 32-bit targets.
    let expected = u64::from(count) * ENTRY_LEN as u64;
    match (body.len() as u64).cmp(&expected) {
        Ordering::Less => return Err(ScancodeMapError::Truncated),
        Ordering::Greater => return Err(ScancodeMapError::TrailingData),
        Ordering::Equal => {}
    }
    let (entries, terminator) = body.split_at(body.len() - ENTRY_LEN);
    if terminator != [0; ENTRY_LEN] {
        return Err(ScancodeMapError::MissingTerminator);
    }
    entries
        .chunks_exact(ENTRY_LEN)
        .map(|e| {
            let to = u16::from_le_bytes([e[0], e[1]]);
            let from = u16::from_le_bytes([e[2], e[3]]);
            if (from, to) == (0, 0) {
                Err(ScancodeMapError::UnexpectedTerminator)
            } else {
                Ok((from, to))
            }
        })
        .collect()
}

/// Checks pairs before they are written to the registry and resolves scancode aliases.
/// Lenient about which codes exist, so entries of other tools can be preserved.
pub(crate) fn validate_system_pairs(
    pairs: &[(u16, u16)],
) -> Result<Vec<(u16, u16)>, PlatformError> {
    let mut out: Vec<(u16, u16)> = Vec::with_capacity(pairs.len());
    for &(from, to) in pairs {
        let pair = (canonical_scancode(from), canonical_scancode(to));
        let reason = if from == 0 {
            "the source scancode is zero"
        } else if out.iter().any(|p| p.0 == pair.0) {
            "the source key is mapped twice"
        } else {
            out.push(pair);
            continue;
        };
        return Err(PlatformError::InvalidMapping { from, to, reason });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Swap Left Ctrl and Caps Lock.
    const SWAP: [u8; 24] = [
        0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0x3A, 0, 0x1D, 0, 0x1D, 0, 0x3A, 0, 0, 0, 0, 0,
    ];

    #[test]
    fn encodes_known_value() {
        assert_eq!(
            encode_scancode_map(&[(0x1D, 0x3A), (0x3A, 0x1D)]),
            SWAP.to_vec()
        );
    }

    #[test]
    fn decodes_known_value() {
        assert_eq!(
            decode_scancode_map(&SWAP),
            Ok(vec![(0x1D, 0x3A), (0x3A, 0x1D)])
        );
    }

    #[test]
    fn target_precedes_source_and_prefix_is_the_high_byte() {
        // Right Alt (E0 38) acts as Page Up (E0 49).
        let bytes = encode_scancode_map(&[(0xE038, 0xE049)]);
        assert_eq!(bytes[8..12], [2, 0, 0, 0]);
        assert_eq!(bytes[12..16], [0x49, 0xE0, 0x38, 0xE0]);
        assert_eq!(bytes[16..], [0, 0, 0, 0]);
    }

    #[test]
    fn empty_map_counts_only_the_terminator() {
        let bytes = encode_scancode_map(&[]);
        assert_eq!(bytes, [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(decode_scancode_map(&bytes), Ok(vec![]));
    }

    #[test]
    fn round_trips_every_scancode() {
        let pairs: Vec<_> = [0x0000u16, 0xE000]
            .iter()
            .flat_map(|p| (1..=0x7F).map(move |c| (p | c, p | (0x80 - c))))
            .chain([(0xE11D, 0x45), (0x3A, 0)])
            .collect();
        let bytes = encode_scancode_map(&pairs);
        assert_eq!(bytes.len(), 12 + 4 * (pairs.len() + 1));
        assert_eq!(bytes[8..12], (pairs.len() as u32 + 1).to_le_bytes());
        assert_eq!(decode_scancode_map(&bytes), Ok(pairs));
    }

    #[test]
    fn every_truncation_is_rejected() {
        for len in 0..SWAP.len() {
            assert_eq!(
                decode_scancode_map(&SWAP[..len]),
                Err(ScancodeMapError::Truncated),
                "length {len}"
            );
        }
    }

    #[test]
    fn rejects_malformed_values() {
        let patched = |at: usize, value: u8| {
            let mut bytes = SWAP.to_vec();
            bytes[at] = value;
            decode_scancode_map(&bytes)
        };
        for at in 0..8 {
            assert_eq!(patched(at, 1), Err(ScancodeMapError::UnsupportedHeader));
        }
        assert_eq!(patched(8, 0), Err(ScancodeMapError::MissingTerminator));
        assert_eq!(patched(8, 2), Err(ScancodeMapError::TrailingData));
        assert_eq!(patched(8, 4), Err(ScancodeMapError::Truncated));
        assert_eq!(patched(11, 0xFF), Err(ScancodeMapError::Truncated));
        assert_eq!(patched(20, 1), Err(ScancodeMapError::MissingTerminator));

        let mut early = SWAP.to_vec();
        early[12..16].fill(0);
        assert_eq!(
            decode_scancode_map(&early),
            Err(ScancodeMapError::UnexpectedTerminator)
        );

        let mut trailing = SWAP.to_vec();
        trailing.push(0);
        assert_eq!(
            decode_scancode_map(&trailing),
            Err(ScancodeMapError::TrailingData)
        );
    }

    #[test]
    fn system_pairs_are_validated() {
        assert_eq!(
            validate_system_pairs(&[(0xE045, 0x3A), (0x3A, 0)]),
            Ok(vec![(0x45, 0x3A), (0x3A, 0)])
        );
        assert!(validate_system_pairs(&[(0, 0x3A)]).is_err());
        assert!(validate_system_pairs(&[(0x45, 1), (0xE045, 2)]).is_err());
    }
}
