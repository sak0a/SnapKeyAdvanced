//! The system-wide remap: how our bindings coexist with other entries of the `Scancode Map`.
//!
//! An entry is *ours to manage* when both keys are in the key table, whoever wrote it; the UI
//! shows those as installed. All others (disabled keys, unknown scancodes) are *foreign*: they
//! are counted, preserved by every write, and never overwritten.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use snapkey_core::config::MAX_BINDINGS;
use snapkey_core::keys::{key_by_code, key_by_scancode};
use snapkey_platform::{read_system_remap, write_system_remap, PlatformError, RemapEngine};

use crate::error::{AppError, Result};

/// `(from, to)` scancodes.
pub type Pair = (u16, u16);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RemapPair {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemRemapStatus {
    pub supported: bool,
    pub installed: Vec<RemapPair>,
    pub foreign_entries: usize,
    pub pending_restart: bool,
    pub last_error: Option<String>,
}

/// A change to the system remap.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    /// Replaces all entries we manage by these.
    Apply(Vec<Pair>),
    /// Removes all entries we manage.
    Clear,
}

impl Change {
    /// Checks bindings received from the UI.
    pub fn apply(bindings: &[RemapPair]) -> Result<Self> {
        let scancode = |code: &str| {
            key_by_code(code)
                .map(|k| k.scancode)
                .ok_or_else(|| invalid("Unknown key code"))
        };
        let pairs = bindings
            .iter()
            .map(|b| Ok((scancode(&b.from)?, scancode(&b.to)?)))
            .collect::<Result<Vec<_>>>()?;
        Self::apply_pairs(pairs)
    }

    /// Checks scancode pairs, including those the elevated process gets as an argument.
    pub fn apply_pairs(pairs: Vec<Pair>) -> Result<Self> {
        if pairs.is_empty() || pairs.len() > MAX_BINDINGS {
            return Err(invalid("Between 1 and 128 bindings are required"));
        }
        let mut sources = HashSet::new();
        for pair in &pairs {
            if !is_ours(pair) {
                return Err(invalid("A binding needs two different, supported keys"));
            }
            if !sources.insert(pair.0) {
                return Err(invalid("A key is bound more than once"));
            }
        }
        Ok(Self::Apply(pairs))
    }

    /// The complete list to write, given what is installed.
    pub fn merge_into(&self, installed: &[Pair]) -> Result<Vec<Pair>> {
        let ours: &[Pair] = match self {
            Self::Apply(pairs) => pairs,
            Self::Clear => &[],
        };
        let mut merged: Vec<Pair> = installed.iter().copied().filter(|p| !is_ours(p)).collect();
        for pair in ours {
            if merged.iter().any(|p| p.0 == pair.0) {
                let key = key_by_scancode(pair.0).map_or("A key", |k| k.code);
                return Err(AppError::new(
                    "foreignEntryConflict",
                    format!(
                        "{key} is already changed system-wide by another tool. Remove that entry there first."
                    ),
                ));
            }
        }
        merged.extend_from_slice(ours);
        Ok(merged)
    }

    /// Merges and writes. Needs elevation.
    pub fn write(&self) -> Result<()> {
        let merged = self.merge_into(&read_installed()?)?;
        Ok(write_system_remap(&merged)?)
    }
}

fn invalid(message: &str) -> AppError {
    AppError::new("invalidBindings", message)
}

fn is_ours(&(from, to): &Pair) -> bool {
    from != to && key_by_scancode(from).is_some() && key_by_scancode(to).is_some()
}

/// Splits entries into the bindings we can show and the number of foreign ones.
fn describe(entries: &[Pair]) -> (Vec<RemapPair>, usize) {
    let code = |scancode| key_by_scancode(scancode).map(|k| k.code.to_owned());
    let installed: Vec<_> = entries
        .iter()
        .filter(|p| is_ours(p))
        .filter_map(|p| {
            Some(RemapPair {
                from: code(p.0)?,
                to: code(p.1)?,
            })
        })
        .collect();
    let foreign = entries.len() - installed.len();
    (installed, foreign)
}

fn read_installed() -> std::result::Result<Vec<Pair>, PlatformError> {
    Ok(normalize(read_system_remap()?))
}

/// Resolves the NumLock alias, which the platform layer resolves on writing.
fn normalize(entries: Vec<Pair>) -> Vec<Pair> {
    let canonical = |sc| if sc == 0xE045 { 0x45 } else { sc };
    entries
        .into_iter()
        .map(|(from, to)| (canonical(from), canonical(to)))
        .collect()
}

/// Tracks what this session changed. Reads the registry but never writes it.
#[derive(Default)]
pub struct SystemRemap {
    /// What was installed before our first change, which is what Windows uses until a restart.
    before_change: Option<Vec<Pair>>,
}

impl SystemRemap {
    pub fn status(&self) -> SystemRemapStatus {
        self.status_of(read_installed(), RemapEngine::capabilities().system_remap)
    }

    fn status_of(
        &self,
        entries: std::result::Result<Vec<Pair>, PlatformError>,
        supported: bool,
    ) -> SystemRemapStatus {
        let (entries, last_error) = match entries {
            Ok(entries) => (entries, None),
            Err(_) if !supported => (Vec::new(), None),
            Err(e) => (Vec::new(), Some(e.to_string())),
        };
        let (installed, foreign_entries) = describe(&entries);
        SystemRemapStatus {
            supported,
            installed,
            foreign_entries,
            pending_restart: self.before_change.as_ref().is_some_and(|b| *b != entries),
            last_error,
        }
    }

    /// Makes `change` through `write`, which is skipped when nothing would change.
    pub fn change(
        &mut self,
        change: &Change,
        write: impl FnOnce(&Change) -> Result<()>,
    ) -> Result<()> {
        let before = read_installed()?;
        if change.merge_into(&before)? == before {
            return Ok(());
        }
        write(change)?;
        self.before_change.get_or_insert(before);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: u16 = 0x1E;
    const B: u16 = 0x30;
    const CAPS: u16 = 0x3A;
    const ESC: u16 = 0x01;
    const UP: u16 = 0xE048;
    /// "Volume up", not in the key table.
    const MEDIA: u16 = 0xE030;

    fn pair(from: &str, to: &str) -> RemapPair {
        RemapPair {
            from: from.into(),
            to: to.into(),
        }
    }

    #[test]
    fn bindings_become_scancodes() {
        assert_eq!(
            Change::apply(&[pair("KeyA", "KeyB"), pair("ArrowUp", "Escape")]),
            Ok(Change::Apply(vec![(A, B), (UP, ESC)]))
        );
    }

    #[test]
    fn invalid_bindings_are_rejected() {
        let rejected = |bindings: &[RemapPair]| {
            assert_eq!(
                Change::apply(bindings).unwrap_err().code,
                "invalidBindings",
                "{bindings:?}"
            );
        };
        rejected(&[]);
        rejected(&[pair("KeyA", "KeyA")]);
        rejected(&[pair("KeyA", "Nope")]);
        rejected(&[pair("KeyA", "KeyB"), pair("KeyA", "KeyC")]);
        rejected(&vec![pair("KeyA", "KeyB"); MAX_BINDINGS + 1]);
    }

    #[test]
    fn describes_known_and_foreign_entries() {
        let entries = [(A, B), (CAPS, 0), (MEDIA, A), (A, MEDIA), (UP, ESC)];
        assert_eq!(
            describe(&entries),
            (vec![pair("KeyA", "KeyB"), pair("ArrowUp", "Escape")], 3)
        );
    }

    #[test]
    fn applying_replaces_ours_and_keeps_foreign_entries() {
        let installed = [(A, B), (CAPS, 0), (MEDIA, A)];
        let change = Change::Apply(vec![(UP, ESC)]);
        assert_eq!(
            change.merge_into(&installed),
            Ok(vec![(CAPS, 0), (MEDIA, A), (UP, ESC)])
        );
        assert_eq!(change.merge_into(&[]), Ok(vec![(UP, ESC)]));
    }

    #[test]
    fn clearing_keeps_foreign_entries() {
        assert_eq!(
            Change::Clear.merge_into(&[(A, B), (CAPS, 0)]),
            Ok(vec![(CAPS, 0)])
        );
        assert_eq!(Change::Clear.merge_into(&[(A, B)]), Ok(vec![]));
    }

    #[test]
    fn foreign_entries_are_never_overwritten() {
        let error = Change::Apply(vec![(CAPS, ESC)])
            .merge_into(&[(CAPS, 0)])
            .unwrap_err();
        assert_eq!(error.code, "foreignEntryConflict");
        assert!(error.message.contains("CapsLock"));
    }

    #[test]
    fn num_lock_alias_is_recognized() {
        let entries = normalize(vec![(0xE045, A), (B, 0xE045)]);
        assert_eq!(entries, [(0x45, A), (B, 0x45)]);
        assert_eq!(
            describe(&entries).0,
            [pair("NumLock", "KeyA"), pair("KeyB", "NumLock")]
        );
    }

    #[test]
    fn restart_is_pending_while_the_value_differs_from_the_booted_one() {
        let mut state = SystemRemap::default();
        assert!(!state.status_of(Ok(vec![(A, B)]), true).pending_restart);
        state.before_change = Some(vec![]);
        assert!(state.status_of(Ok(vec![(A, B)]), true).pending_restart);
        assert!(!state.status_of(Ok(vec![]), true).pending_restart);
    }

    #[test]
    fn status_reports_errors_only_where_supported() {
        let status = |supported| {
            SystemRemap::default().status_of(Err(PlatformError::Unsupported), supported)
        };
        assert!(status(true).last_error.is_some());
        assert_eq!(status(false).last_error, None);
        assert_eq!(
            serde_json::to_value(status(false)).unwrap(),
            serde_json::json!({
                "supported": false,
                "installed": [],
                "foreignEntries": 0,
                "pendingRestart": false,
                "lastError": null
            })
        );
    }
}
