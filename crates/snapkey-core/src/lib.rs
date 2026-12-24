//! Platform-independent core of SnapKey Advanced.
//!
//! * [`keys`]: the supported key table (W3C `code`, set-1 scancode, Windows virtual key).
//! * [`config`]: config v4 types, validation and text import.
//! * [`migrate`]: conversion of v3 configuration files.
//! * [`remap`]: the live one-to-one remap list of a profile.
//! * [`sim`]: the deterministic offline simulator. It is the only consumer of key groups.

#![forbid(unsafe_code)]
#![warn(missing_docs)]

pub mod config;
pub mod keys;
pub mod migrate;
pub mod remap;
pub mod sim;

pub use config::{
    classify_layout_family, parse_config_text, to_pretty_json, validate, validate_profile, Binding,
    Config, ErrorCode, ImportResult, KeyCode, KeyGroup, Layout, LayoutSetting, Profile,
    ReducedMotion, Resolution, Settings, Theme, ValidationError,
};
pub use migrate::{migrate_legacy, MigrationReport};
pub use remap::effective_remaps;
pub use sim::{simulate, SimError, SimulationResult, SynthEvent};
