//! Deterministic offline simulator for bindings and key groups.
//!
//! State is a pure function of the ordered list of held input keys: each is mapped through
//! the enabled bindings, then groups are resolved on the mapped keys. All reported
//! [`KeyState`] keys are therefore *mapped* keys; the unmapped key is in [`SimStep::input`].
//! When two input keys map to the same key, it stays held until both are released.

use crate::config::{
    quote, validate_profile, KeyCode, KeyGroup, Profile, Resolution, ValidationError,
};
use crate::keys::key_by_code;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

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

/// A held input key and what it maps to.
struct Held {
    input: &'static str,
    mapped: &'static str,
}

/// Runs `events` through the bindings and groups of `profile`.
///
/// Repeated presses of a held key and releases of a key that is not held are no-op steps
/// with empty `outputs`.
pub fn simulate(profile: &Profile, events: &[SynthEvent]) -> Result<SimulationResult, SimError> {
    if events.len() > MAX_EVENTS {
        return Err(SimError::TooManyEvents(events.len()));
    }
    validate_profile(profile).map_err(SimError::InvalidProfile)?;

    let bindings: HashMap<&str, &'static str> = profile
        .bindings
        .iter()
        .filter(|b| b.enabled)
        .filter_map(|b| Some((b.from.as_str(), key_by_code(&b.to)?.code)))
        .collect();

    let mut held: Vec<Held> = Vec::new();
    let mut state = KeyState::default();
    let mut steps = Vec::with_capacity(events.len());
    for (index, event) in events.iter().enumerate() {
        let input = key_by_code(&event.code)
            .ok_or_else(|| SimError::UnknownKey {
                index,
                code: event.code.clone(),
            })?
            .code;
        let position = held.iter().position(|h| h.input == input);
        match (event.down, position) {
            (true, None) => held.push(Held {
                input,
                mapped: bindings.get(input).copied().unwrap_or(input),
            }),
            (false, Some(i)) => {
                held.remove(i);
            }
            _ => {}
        }
        let (next, conflicts) = resolve(&held, &profile.groups);
        let outputs = transitions(&state.logical_down, &next.logical_down);
        state = next;
        steps.push(SimStep {
            index,
            input: event.clone(),
            state: state.clone(),
            outputs,
            conflicts,
        });
    }
    Ok(SimulationResult {
        steps,
        final_state: state,
    })
}

fn resolve(held: &[Held], groups: &[KeyGroup]) -> (KeyState, Vec<Conflict>) {
    let mut physical: Vec<&'static str> = Vec::new();
    for h in held {
        if !physical.contains(&h.mapped) {
            physical.push(h.mapped);
        }
    }

    let mut suppressed: Vec<&'static str> = Vec::new();
    let mut conflicts = Vec::new();
    for group in groups {
        let is_member = |code: &str| group.keys.iter().any(|k| k == code);
        let members: Vec<_> = physical.iter().copied().filter(|c| is_member(c)).collect();
        if members.len() < 2 {
            continue;
        }
        let winner = match group.resolution {
            Resolution::FirstInput => members.first().copied(),
            // Searched in `held`, so a second input key mapped to a member counts as a press.
            Resolution::LastInput => held.iter().rev().map(|h| h.mapped).find(|c| is_member(c)),
            Resolution::Neutral => None,
        };
        suppressed.extend(members.iter().filter(|c| Some(**c) != winner));
        conflicts.push(Conflict {
            group_id: group.id.clone(),
            keys: members.iter().map(ToString::to_string).collect(),
            winner: winner.map(String::from),
        });
    }

    let (suppressed, logical): (Vec<&str>, Vec<&str>) =
        physical.iter().partition(|c| suppressed.contains(c));
    let owned = |codes: Vec<&str>| codes.into_iter().map(String::from).collect();
    let state = KeyState {
        physical_down: owned(physical),
        logical_down: owned(logical),
        suppressed: owned(suppressed),
    };
    (state, conflicts)
}

fn transitions(before: &[KeyCode], after: &[KeyCode]) -> Vec<OutputEvent> {
    let missing_from = |other: &[KeyCode], keys: &[KeyCode], down| {
        keys.iter()
            .filter(|k| !other.contains(k))
            .map(|k| OutputEvent {
                code: k.clone(),
                down,
            })
            .collect::<Vec<_>>()
    };
    let mut outputs = missing_from(after, before, false);
    outputs.extend(missing_from(before, after, true));
    outputs
}
