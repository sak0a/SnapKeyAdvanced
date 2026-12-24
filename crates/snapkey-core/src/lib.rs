//! Platform-independent core of SnapKey Advanced.
//!
//! * [`keys`]: the supported key table (W3C `code`, set-1 scancode, Windows virtual key).
//! * [`config`]: config v4 types, validation and text import.
//! * [`migrate`]: conversion of v3 configuration files.
//! * [`remap`]: the live one-to-one remap list of a profile.
//! * [`apps`]: which profile applies to the application in the foreground.
//! * [`plan`]: everything the live engine needs, compiled from a config.
//! * [`resolver`]: the state machine for bindings and key groups, used by both the live engine
//!   and the simulator.
//! * [`sim`]: the deterministic offline simulator.

#![forbid(unsafe_code)]
#![warn(missing_docs)]

pub mod apps;
pub mod config;
pub mod keys;
pub mod migrate;
pub mod plan;
pub mod remap;
pub mod resolver;
pub mod sim;

pub use apps::{
    list_prohibition_advisories, resolve_app_plan, AppliedKind, AppliedPlan, ProhibitionAdvisory,
};
pub use config::{
    classify_layout_family, parse_config_text, to_pretty_json, validate, validate_profile,
    AppAction, AppRule, Binding, Config, ErrorCode, ImportResult, KeyCode, KeyGroup, Layout,
    LayoutSetting, Profile, ReducedMotion, Resolution, Settings, Theme, ValidationError,
};
pub use migrate::{migrate_legacy, MigrationReport};
pub use plan::{EnginePlan, GroupPlan, PlanEntry, ProfilePlan};
pub use remap::effective_remaps;
pub use resolver::{KeyOutput, Outputs, Resolver};
pub use sim::{simulate, SimError, SimulationResult, SynthEvent};
