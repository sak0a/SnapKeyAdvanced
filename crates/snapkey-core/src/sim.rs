//! Deterministic offline simulator for bindings and key groups.
//!
//! The state machine is [`crate::resolver`], which the live engine uses as well.
//! State is a pure function of the ordered list of held input keys: each is mapped through
//! the enabled bindings, then groups are resolved on the mapped keys. All reported
//! [`KeyState`] keys are therefore *mapped* keys; the unmapped key is in [`SimStep::input`].
//! When two input keys map to the same key, it stays held until both are released.

use crate::config::{quote, validate_profile, KeyCode, KeyGroup, Profile, ValidationError};
use crate::keys::{key_by_code, key_by_scancode};
use crate::plan::ProfilePlan;
use crate::resolver::Resolver;
use serde::{Deserialize, Serialize};

/// Maximum number of events per [`simulate`] call.
pub const MAX_EVENTS: usize = 2000;

/// A synthetic key event.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SynthEvent {
    /// Input key, before bindings.
    pub code: KeyCode,
    /// `true` for press, `false` for release.
    pub down: bool,
    /// Timestamp in milliseconds. Echoed only; events are processed in list order.
    pub t_ms: f64,
}

/// A key transition the simulator would emit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputEvent {
    /// Mapped key.
    pub code: KeyCode,
    /// `true` for press, `false` for release.
    pub down: bool,
}

/// Key state after a step. All lists are in press order and hold mapped keys.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyState {
    /// Keys held, after mapping.
    pub physical_down: Vec<KeyCode>,
    /// Keys that are down after group resolution.
    pub logical_down: Vec<KeyCode>,
    /// `physical_down` without `logical_down`.
    pub suppressed: Vec<KeyCode>,
}

/// A group with at least two held members.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    /// The group.
    pub group_id: String,
    /// Its held members, in press order.
    pub keys: Vec<KeyCode>,
    /// The member that is logically down; `None` for neutral resolution.
    pub winner: Option<KeyCode>,
}

/// The result of one input event.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimStep {
    /// Position of the event in the input.
    pub index: usize,
    /// The event as given.
    pub input: SynthEvent,
    /// State after the event.
    #[serde(flatten)]
    pub state: KeyState,
    /// Transitions caused by the event, releases first.
    pub outputs: Vec<OutputEvent>,
    /// Conflicts after the event, in group order.
    pub conflicts: Vec<Conflict>,
}

/// The result of a simulation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimulationResult {
    /// One step per event.
    pub steps: Vec<SimStep>,
    /// State after the last event.
    #[serde(rename = "final")]
    pub final_state: KeyState,
}

/// Why a simulation was refused.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SimError {
    /// More than [`MAX_EVENTS`] events.
    #[error("Too many events: {0} (at most {MAX_EVENTS} are allowed)")]
    TooManyEvents(usize),
    /// An event names a key outside the supported set.
    #[error("Event {index} has the unknown key code {}", quote(.code))]
    UnknownKey {
        /// Event position.
        index: usize,
        /// The unknown code.
        code: String,
    },
    /// The profile breaks a validation rule.
    #[error("The profile is invalid: {}", first_message(.0))]
    InvalidProfile(Vec<ValidationError>),
}

impl SimError {
    /// Stable code for the IPC error shape.
    pub fn code(&self) -> &'static str {
        match self {
            Self::TooManyEvents(_) => "too_many_events",
            Self::UnknownKey { .. } => "unknown_key",
            Self::InvalidProfile(_) => "invalid_profile",
        }
    }
}

fn first_message(errors: &[ValidationError]) -> String {
    errors.first().map(ToString::to_string).unwrap_or_default()
}

/// Runs `events` through the bindings and groups of `profile`.
///
/// Repeated presses of a held key and releases of a key that is not held are no-op steps
/// with empty `outputs`. Decisions come from [`Resolver`], the same code the live engine uses.
pub fn simulate(profile: &Profile, events: &[SynthEvent]) -> Result<SimulationResult, SimError> {
    if events.len() > MAX_EVENTS {
        return Err(SimError::TooManyEvents(events.len()));
    }
    validate_profile(profile).map_err(SimError::InvalidProfile)?;

    let mut resolver = Resolver::new(&ProfilePlan::new(profile, true));
    let mut state = KeyState::default();
    let mut steps = Vec::with_capacity(events.len());
    for (index, event) in events.iter().enumerate() {
        let input = key_by_code(&event.code).ok_or_else(|| SimError::UnknownKey {
            index,
            code: event.code.clone(),
        })?;
        let outputs = resolver
            .on_event(input.scancode, event.down)
            .iter()
            .map(|o| OutputEvent {
                code: code_of(o.scancode).into(),
                down: o.down,
            })
            .collect();
        state = key_state(&resolver);
        steps.push(SimStep {
            index,
            input: event.clone(),
            conflicts: conflicts(&state, &profile.groups),
            state: state.clone(),
            outputs,
        });
    }
    Ok(SimulationResult {
        steps,
        final_state: state,
    })
}

/// The resolver only returns keys of the event or the plan, which all come from the table.
fn code_of(scancode: u16) -> &'static str {
    key_by_scancode(scancode).map_or("", |k| k.code)
}

fn key_state(resolver: &Resolver) -> KeyState {
    let mut state = KeyState::default();
    for key in resolver.held_targets() {
        let code = code_of(key);
        if state.physical_down.iter().any(|c| c == code) {
            continue;
        }
        state.physical_down.push(code.into());
        if resolver.is_down(key) {
            state.logical_down.push(code.into());
        } else {
            state.suppressed.push(code.into());
        }
    }
    state
}

fn conflicts(state: &KeyState, groups: &[KeyGroup]) -> Vec<Conflict> {
    let members = |group: &KeyGroup, keys: &[KeyCode]| -> Vec<KeyCode> {
        let is_member = |k: &&KeyCode| group.keys.contains(k);
        keys.iter().filter(is_member).cloned().collect()
    };
    groups
        .iter()
        .filter_map(|group| {
            let keys = members(group, &state.physical_down);
            (keys.len() >= 2).then(|| Conflict {
                group_id: group.id.clone(),
                winner: members(group, &state.logical_down).pop(),
                keys,
            })
        })
        .collect()
}
