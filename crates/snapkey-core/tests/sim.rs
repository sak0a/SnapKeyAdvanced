mod common;

use common::{binding, group, profile, Rng};
use snapkey_core::sim::*;
use snapkey_core::*;

/// Parses `"+KeyA -KeyA"` into events.
fn events(script: &str) -> Vec<SynthEvent> {
    script
        .split_whitespace()
        .enumerate()
        .map(|(i, token)| SynthEvent {
            code: token[1..].into(),
            down: token.starts_with('+'),
            t_ms: i as f64,
        })
        .collect()
}

/// Runs a script and renders each step as `outputs|logical|suppressed`.
fn run(profile: &Profile, script: &str) -> Vec<String> {
    let result = simulate(profile, &events(script)).unwrap();
    result
        .steps
        .iter()
        .map(|s| {
            let outputs: Vec<_> = s
                .outputs
                .iter()
                .map(|o| format!("{}{}", if o.down { '+' } else { '-' }, o.code))
                .collect();
            format!(
                "{}|{}|{}",
                outputs.join(" "),
                s.state.logical_down.join(" "),
                s.state.suppressed.join(" ")
            )
        })
        .collect()
}

fn ad(resolution: Resolution) -> Profile {
    profile(vec![], vec![group("h", &["KeyA", "KeyD"], resolution)])
}

#[test]
fn last_input_restores_the_previous_key() {
    assert_eq!(
        run(&ad(Resolution::LastInput), "+KeyA +KeyD -KeyD -KeyA"),
        [
            "+KeyA|KeyA|",
            "-KeyA +KeyD|KeyD|KeyA",
            "-KeyD +KeyA|KeyA|",
            "-KeyA||"
        ]
    );
    // Releasing the suppressed key emits nothing.
    assert_eq!(
        run(&ad(Resolution::LastInput), "+KeyA +KeyD -KeyA -KeyD"),
        ["+KeyA|KeyA|", "-KeyA +KeyD|KeyD|KeyA", "|KeyD|", "-KeyD||"]
    );
}

#[test]
fn last_input_with_three_members_unwinds_in_press_order() {
    let p = profile(
        vec![],
        vec![group("g", &["KeyA", "KeyS", "KeyD"], Resolution::LastInput)],
    );
    assert_eq!(
        run(&p, "+KeyD +KeyA +KeyS -KeyA -KeyS"),
        [
            "+KeyD|KeyD|",
            "-KeyD +KeyA|KeyA|KeyD",
            "-KeyA +KeyS|KeyS|KeyD KeyA",
            "|KeyS|KeyD",
            "-KeyS +KeyD|KeyD|"
        ]
    );
}

#[test]
fn first_input_keeps_the_earliest_key() {
    assert_eq!(
        run(&ad(Resolution::FirstInput), "+KeyA +KeyD -KeyA -KeyD"),
        ["+KeyA|KeyA|", "|KeyA|KeyD", "-KeyA +KeyD|KeyD|", "-KeyD||"]
    );
}

#[test]
fn neutral_cancels_while_two_are_held() {
    assert_eq!(
        run(&ad(Resolution::Neutral), "+KeyA +KeyD -KeyA -KeyD"),
        ["+KeyA|KeyA|", "-KeyA||KeyA KeyD", "+KeyD|KeyD|", "-KeyD||"]
    );
}

#[test]
fn conflicts_name_the_winner() {
    for (resolution, winner) in [
        (Resolution::LastInput, Some("KeyD")),
        (Resolution::FirstInput, Some("KeyA")),
        (Resolution::Neutral, None),
    ] {
        let result = simulate(&ad(resolution), &events("+KeyA +KeyD -KeyA")).unwrap();
        assert!(result.steps[0].conflicts.is_empty());
        assert_eq!(
            result.steps[1].conflicts,
            [Conflict {
                group_id: "h".into(),
                keys: vec!["KeyA".into(), "KeyD".into()],
                winner: winner.map(String::from),
            }]
        );
        assert!(result.steps[2].conflicts.is_empty());
    }
}

#[test]
fn repeats_and_stray_releases_are_no_ops() {
    // The repeated KeyA must not count as a newer press than KeyD.
    assert_eq!(
        run(&ad(Resolution::LastInput), "-KeyA +KeyA +KeyD +KeyA -KeyS"),
        [
            "||",
            "+KeyA|KeyA|",
            "-KeyA +KeyD|KeyD|KeyA",
            "|KeyD|KeyA",
            "|KeyD|KeyA"
        ]
    );
}

#[test]
fn ungrouped_keys_and_separate_groups_are_independent() {
    let p = &Config::default().profiles[0];
    assert_eq!(
        run(p, "+KeyA +KeyW +Space +KeyD"),
        [
            "+KeyA|KeyA|",
            "+KeyW|KeyA KeyW|",
            "+Space|KeyA KeyW Space|",
            "-KeyA +KeyD|KeyW Space KeyD|KeyA"
        ]
    );
}

#[test]
fn swap_is_single_pass() {
    let p = profile(
        vec![binding("1", "KeyA", "KeyB"), binding("2", "KeyB", "KeyA")],
        vec![],
    );
    assert_eq!(
        run(&p, "+KeyA +KeyB -KeyA -KeyB"),
        ["+KeyB|KeyB|", "+KeyA|KeyB KeyA|", "-KeyB|KeyA|", "-KeyA||"]
    );
}

#[test]
fn groups_see_mapped_keys() {
    let p = profile(
        vec![
            binding("1", "ArrowLeft", "KeyA"),
            binding("2", "KeyD", "KeyX"),
            Binding {
                enabled: false,
                ..binding("3", "KeyA", "KeyZ")
            },
        ],
        vec![group("h", &["KeyA", "KeyD"], Resolution::LastInput)],
    );
    // KeyD is mapped away, so it does not conflict; ArrowLeft acts as KeyA.
    let result = simulate(&p, &events("+ArrowLeft +KeyD")).unwrap();
    assert_eq!(result.final_state.physical_down, ["KeyA", "KeyX"]);
    assert_eq!(result.final_state.logical_down, ["KeyA", "KeyX"]);
    assert!(result.steps[1].conflicts.is_empty());
    assert_eq!(result.steps[0].input.code, "ArrowLeft");
}

#[test]
fn two_inputs_sharing_a_target() {
    let p = profile(
        vec![binding("1", "KeyQ", "KeyA")],
        vec![group("h", &["KeyA", "KeyD"], Resolution::LastInput)],
    );
    // KeyA stays held until both inputs are up.
    assert_eq!(
        run(&p, "+KeyA +KeyQ -KeyA -KeyQ"),
        ["+KeyA|KeyA|", "|KeyA|", "|KeyA|", "-KeyA||"]
    );
    // KeyQ is the newest press of KeyA; once released, KeyD is the newest again.
    assert_eq!(
        run(&p, "+KeyA +KeyD +KeyQ -KeyQ"),
        [
            "+KeyA|KeyA|",
            "-KeyA +KeyD|KeyD|KeyA",
            "-KeyD +KeyA|KeyA|KeyD",
            "-KeyA +KeyD|KeyD|KeyA"
        ]
    );
}

#[test]
fn wire_shape() {
    let result = simulate(&ad(Resolution::Neutral), &events("+KeyA +KeyD")).unwrap();
    let wire = serde_json::to_value(&result).unwrap();
    assert_eq!(
        wire["steps"][1],
        serde_json::json!({
            "index": 1,
            "input": { "code": "KeyD", "down": true, "tMs": 1.0 },
            "physicalDown": ["KeyA", "KeyD"],
            "logicalDown": [],
            "suppressed": ["KeyA", "KeyD"],
            "outputs": [{ "code": "KeyA", "down": false }],
            "conflicts": [{ "groupId": "h", "keys": ["KeyA", "KeyD"], "winner": null }]
        })
    );
    assert_eq!(
        wire["final"],
        serde_json::json!({
            "physicalDown": ["KeyA", "KeyD"], "logicalDown": [], "suppressed": ["KeyA", "KeyD"]
        })
    );
    assert_eq!(
        serde_json::from_value::<SimulationResult>(wire).unwrap(),
        result
    );
    // Integer timestamps, as JavaScript sends them, are accepted.
    let event: SynthEvent = serde_json::from_str(r#"{"code":"KeyA","down":true,"tMs":5}"#).unwrap();
    assert_eq!(event.t_ms, 5.0);
}

#[test]
fn refuses_bad_input() {
    let p = ad(Resolution::LastInput);
    let max = vec![events("+KeyA").remove(0); MAX_EVENTS];
    assert_eq!(simulate(&p, &max).unwrap().steps.len(), MAX_EVENTS);
    let over = vec![max[0].clone(); MAX_EVENTS + 1];
    assert_eq!(simulate(&p, &over).unwrap_err().code(), "too_many_events");
    let unknown = simulate(&p, &events("+KeyA +Nope")).unwrap_err();
    assert_eq!(unknown.code(), "unknown_key");
    assert!(unknown.to_string().contains("Event 1"));
    let bad = profile(vec![binding("1", "KeyA", "KeyA")], vec![]);
    assert_eq!(simulate(&bad, &[]).unwrap_err().code(), "invalid_profile");
    assert!(simulate(&p, &[]).unwrap().steps.is_empty());
}

#[test]
fn random_runs_uphold_the_invariants() {
    // A small key pool makes conflicts, repeats and shared targets frequent.
    const POOL: [&str; 8] = [
        "KeyA", "KeyD", "KeyW", "KeyS", "KeyQ", "KeyE", "Space", "ArrowUp",
    ];
    const MODES: [Resolution; 3] = [
        Resolution::LastInput,
        Resolution::FirstInput,
        Resolution::Neutral,
    ];
    let mut rng = Rng(0xD1CE);
    for _ in 0..300 {
        let mut bindings = Vec::new();
        for (i, from) in POOL.iter().enumerate() {
            let to = POOL[rng.below(POOL.len())];
            if *from != to && rng.below(3) == 0 {
                bindings.push(binding(&i.to_string(), from, to));
            }
        }
        let split = 2 + rng.below(3);
        let p = profile(
            bindings,
            vec![
                group("a", &POOL[..split], MODES[rng.below(3)]),
                group("b", &POOL[split..split + 2], MODES[rng.below(3)]),
            ],
        );
        let input: Vec<SynthEvent> = (0..200)
            .map(|i| SynthEvent {
                code: POOL[rng.below(POOL.len())].into(),
                down: rng.below(2) == 0,
                t_ms: i as f64,
            })
            .collect();
        let result = simulate(&p, &input).unwrap();
        assert_eq!(result, simulate(&p, &input).unwrap(), "deterministic");
        assert_eq!(result.steps.len(), input.len());
        assert_eq!(result.steps.last().unwrap().state, result.final_state);

        let mut logical: Vec<String> = Vec::new();
        for step in &result.steps {
            let s = &step.state;
            for key in &s.physical_down {
                assert_ne!(s.logical_down.contains(key), s.suppressed.contains(key));
            }
            assert_eq!(
                s.logical_down.len() + s.suppressed.len(),
                s.physical_down.len()
            );
            // Replaying the outputs reproduces the logical state, without redundant events.
            for output in &step.outputs {
                assert_ne!(logical.contains(&output.code), output.down);
                if output.down {
                    logical.push(output.code.clone());
                } else {
                    logical.retain(|k| *k != output.code);
                }
            }
            let mut expected = s.logical_down.clone();
            let mut actual = logical.clone();
            expected.sort();
            actual.sort();
            assert_eq!(actual, expected);
            // At most one member of each group is logically down.
            for g in &p.groups {
                let down = g.keys.iter().filter(|k| s.logical_down.contains(k)).count();
                assert!(down <= 1);
            }
            for c in &step.conflicts {
                assert!(c.keys.len() >= 2);
                let winners: Vec<_> = c
                    .keys
                    .iter()
                    .filter(|k| s.logical_down.contains(k))
                    .collect();
                assert_eq!(winners, c.winner.iter().collect::<Vec<_>>());
            }
        }
    }
}
