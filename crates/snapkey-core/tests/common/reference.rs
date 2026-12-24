//! The simulator as it was before the shared resolver: state is recomputed from scratch after
//! every event. Kept as the reference model for the differential test.

use snapkey_core::config::{validate_profile, KeyCode, KeyGroup, Profile, Resolution};
use snapkey_core::keys::key_by_code;
use snapkey_core::sim::*;
use std::collections::HashMap;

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
