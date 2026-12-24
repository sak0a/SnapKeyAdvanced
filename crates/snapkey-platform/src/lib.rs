//! Platform layer of SnapKey Advanced.
//!
//! Two independent mechanisms are exposed:
//!
//! * [`RemapEngine`]: a session remap that works while the app runs. On Windows it uses a
//!   `WH_KEYBOARD_LL` hook and `SendInput`, and follows the application in the foreground to
//!   honor app rules. Key groups are applied only where a rule allows them.
//! * [`write_system_remap`] and friends: the documented `Scancode Map` registry value, which
//!   Windows applies itself. It adds no latency but needs elevation and a restart.
//!
//! # Scancodes
//!
//! Keys are plain set-1 make codes (`u16`). Extended keys carry their prefix: `0xE048` is
//! ArrowUp, `0x0048` is Numpad8. Two keys deserve attention:
//!
//! * NumLock is `0x0045` (`0xE045` is accepted as an alias).
//! * Pause is `0xE11D`, the only supported code with an `0xE1` prefix.
//!
//! [`detect_keyboard_layout`] reads which characters the active keyboard layout puts on the keys.
//!
//! On targets other than Windows everything compiles, and every remapping operation returns
//! [`PlatformError::Unsupported`].

#![warn(missing_docs)]
#![deny(unsafe_op_in_unsafe_fn)]
#![deny(clippy::undocumented_unsafe_blocks)]

mod engine;
mod error;
#[cfg_attr(not(windows), allow(dead_code))]
mod remap;
mod scancode_map;

#[cfg(windows)]
#[path = "windows/mod.rs"]
mod imp;
#[cfg(not(windows))]
#[path = "unsupported.rs"]
mod imp;

pub use engine::{Capabilities, EngineOptions, EngineSnapshot, ForegroundChange, RemapEngine};
pub use error::PlatformError;
pub use scancode_map::{decode_scancode_map, encode_scancode_map, ScancodeMapError};

#[cfg(all(windows, feature = "native-tests"))]
pub use imp::SYNTHETIC_SOURCE_MARKER;

/// Reads the installed `Scancode Map` as `(from, to)` pairs. An absent value is an empty list.
///
/// Entries written by other tools are returned as they are, including disabled keys
/// (`to == 0`), so a caller can detect and preserve them. Needs no elevation.
pub fn read_system_remap() -> Result<Vec<(u16, u16)>, PlatformError> {
    imp::read_system_remap()
}

/// Replaces the whole `Scancode Map` value with `pairs`. An empty list removes the value.
///
/// Takes effect after a restart. This overwrites entries of other tools: read them first with
/// [`read_system_remap`] and include those that must survive. `to == 0` disables a key.
///
/// Returns [`PlatformError::AccessDenied`] when the process is not elevated.
pub fn write_system_remap(pairs: &[(u16, u16)]) -> Result<(), PlatformError> {
    if pairs.is_empty() {
        return clear_system_remap();
    }
    imp::write_system_remap(&scancode_map::validate_system_pairs(pairs)?)
}

/// Deletes the `Scancode Map` value. Succeeds when there is none. Takes effect after a restart.
///
/// Returns [`PlatformError::AccessDenied`] when the process is not elevated.
pub fn clear_system_remap() -> Result<(), PlatformError> {
    imp::clear_system_remap()
}

/// Whether this process runs elevated, i.e. may write the system remap.
/// Always `false` on unsupported platforms.
pub fn is_elevated() -> bool {
    imp::is_elevated()
}

/// A keyboard layout of the operating system.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedKeyboardLayout {
    /// Windows keyboard layout identifier: eight hex digits, such as `00000407`.
    pub klid: String,
    /// Display name, such as `German`.
    pub name: String,
    /// Scancode and unshifted label of each key of the main block that types a visible
    /// character. Letters are uppercase. The numpad is not included.
    pub legends: Vec<(u16, String)>,
}

/// Reads the keyboard layout of the foreground window, or of the calling thread when there is
/// none. Changes no state. `None` on unsupported platforms.
pub fn detect_keyboard_layout() -> Option<DetectedKeyboardLayout> {
    imp::detect_keyboard_layout()
}
