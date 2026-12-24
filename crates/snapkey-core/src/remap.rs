//! The live remap list. Key groups are deliberately not an input here.

use crate::config::Profile;
use crate::keys::key_by_code;
use std::collections::HashSet;

/// Returns the enabled bindings of `profile` as `(from_scancode, to_scancode)` pairs.
///
/// Scancodes are those of [`crate::keys::KeyInfo::scancode`]. The list is single-pass:
/// targets are never looked up again. For a valid profile this is a plain translation; for
/// an unvalidated one, unknown keys and self-bindings are skipped and the first enabled
/// binding of a key wins. Key groups never influence the result.
pub fn effective_remaps(profile: &Profile) -> Vec<(u16, u16)> {
    let mut seen = HashSet::new();
    profile
        .bindings
        .iter()
        .filter(|b| b.enabled)
        .filter_map(|b| {
            let from = key_by_code(&b.from)?.scancode;
            let to = key_by_code(&b.to)?.scancode;
            (from != to && seen.insert(from)).then_some((from, to))
        })
        .collect()
}
