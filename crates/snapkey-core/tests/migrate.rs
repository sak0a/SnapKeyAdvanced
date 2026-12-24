mod common;

use common::Rng;
use serde_json::{json, Value};
use snapkey_core::*;

const REAL: &str = include_str!("../../../legacy/config.json");

fn migrate(value: Value) -> (Config, MigrationReport) {
    let (config, report) = migrate_legacy(&value, Layout::Qwerty).unwrap();
    assert_eq!(validate(&config), Ok(()));
    (config, report)
}

fn mentions(lines: &[String], text: &str) -> bool {
    lines.iter().any(|l| l.contains(text))
}

#[test]
fn real_file_under_all_layouts() {
    for (layout, first, second) in [
        (Layout::Qwerty, ["KeyA", "KeyD"], ["KeyS", "KeyW"]),
        (Layout::Qwertz, ["KeyA", "KeyD"], ["KeyS", "KeyW"]),
        (Layout::Azerty, ["KeyQ", "KeyD"], ["KeyS", "KeyZ"]),
    ] {
        let ImportResult::Success {
            config,
            migration: Some(report),
        } = parse_config_text(REAL, layout)
        else {
            panic!("{layout:?}");
        };
        assert_eq!(config.settings.layout, LayoutSetting::Auto);
        assert_eq!(config.schema_version, 4);
        let groups = &config.active_profile().unwrap().groups;
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].name, "Movement Keys 1");
        assert_eq!(groups[0].keys, first);
        assert_eq!(groups[1].name, "Movement Keys 2");
        assert_eq!(groups[1].keys, second);
        assert!(groups.iter().all(|g| g.resolution == Resolution::LastInput));
        assert!(config.profiles[0].bindings.is_empty());

        assert_eq!(report.from_version, "3.0.0");
        for name in [
            "settings.max_delay_ns",
            "settings.min_delay_ns",
            "settings.withoutkeyboard_max_delay_ns",
            "settings.withoutkeyboard_min_delay_ns",
            "settings.use_keyboard",
            "keymap",
        ] {
            assert!(mentions(&report.dropped, name), "{name}");
        }
        assert_eq!(report.dropped.len(), 6);
        assert!(mentions(&report.notes, "simulator"));
    }
}

#[test]
fn letters_move_with_the_layout() {
    let source = json!({ "groups": [{ "id": 1, "name": "g", "keys": [81, 90, 37] }] });
    for (layout, expected) in [
        (Layout::Qwerty, ["KeyQ", "KeyZ", "ArrowLeft"]),
        (Layout::Qwertz, ["KeyQ", "KeyY", "ArrowLeft"]),
        (Layout::Azerty, ["KeyA", "KeyW", "ArrowLeft"]),
    ] {
        let (config, _) = migrate_legacy(&source, layout).unwrap();
        assert_eq!(config.profiles[0].groups[0].keys, expected);
    }
}

#[test]
fn unusable_keys_are_dropped_and_reported() {
    let (config, report) = migrate(json!({
        "groups": [
            { "name": "A", "keys": [65, 255, -1, 65.5, "68", null, [1], 1e30, 65, 68] },
            { "name": "B", "keys": [65, 87, 83] },
            { "name": "C", "keys": [70] },
        ]
    }));
    let groups = &config.profiles[0].groups;
    assert_eq!(groups.len(), 2);
    assert_eq!(groups[0].keys, ["KeyA", "KeyD"]);
    assert_eq!(groups[1].keys, ["KeyW", "KeyS"]);
    assert!(mentions(&report.dropped, "unsupported key code 255"));
    assert!(mentions(&report.dropped, "unsupported key code -1"));
    assert!(mentions(&report.dropped, "unsupported key code \"68\""));
    assert!(mentions(&report.dropped, "KeyA is listed more than once"));
    assert!(mentions(
        &report.dropped,
        "KeyA already belongs to another group"
    ));
    assert!(mentions(&report.dropped, "Group 3 \"C\": fewer than 2"));
}

#[test]
fn generic_modifiers_are_noted() {
    let (config, report) = migrate(json!({ "groups": [{ "keys": [16, 17, 18] }] }));
    assert_eq!(
        config.profiles[0].groups[0].keys,
        ["ShiftLeft", "ControlLeft", "AltLeft"]
    );
    assert_eq!(config.profiles[0].groups[0].name, "Group 1");
    assert!(mentions(&report.notes, "read as ShiftLeft"));
}

#[test]
fn limits_are_enforced_by_dropping() {
    let nine: Vec<u32> = (0x70..0x79).collect();
    let (config, report) = migrate(json!({ "groups": [{ "keys": nine }] }));
    assert_eq!(config.profiles[0].groups[0].keys.len(), 8);
    assert!(mentions(&report.dropped, "F9 exceeds the limit"));

    let vks: Vec<u16> = keys::KEYS
        .iter()
        .filter(|k| k.code != "NumpadEnter")
        .map(|k| k.vk)
        .collect();
    let groups: Vec<Value> = vks.chunks(2).map(|k| json!({ "keys": k })).collect();
    let (config, report) = migrate(json!({ "groups": groups }));
    assert_eq!(config.profiles[0].groups.len(), 32);
    assert!(mentions(&report.dropped, "at most 32 groups"));
}

#[test]
fn names_are_cleaned() {
    let long = format!("  {} tail", "é".repeat(39));
    let (config, _) = migrate(json!({ "groups": [
        { "name": long, "keys": [65, 68] },
        { "name": "   ", "keys": [83, 87] },
        { "name": 7, "keys": [37, 39] },
    ]}));
    let names: Vec<_> = config.profiles[0].groups.iter().map(|g| &g.name).collect();
    assert_eq!(names, [&"é".repeat(39), "Group 2", "Group 3"]);
}

#[test]
fn partial_and_misshapen_files_are_not_fatal() {
    for value in [
        json!({ "groups": null }),
        json!({ "groups": {} }),
        json!({ "groups": [] }),
        json!({ "groups": [1, null, "x", {}, { "keys": 3 }, { "keys": [] }] }),
        json!({ "settings": 3 }),
        json!({ "settings": { "version": {} } }),
        json!({ "keymap": [] }),
    ] {
        let (config, report) = migrate(value);
        assert!(config.profiles[0].groups.is_empty());
        assert_eq!(report.from_version, "unknown");
        assert!(mentions(&report.notes, "No key groups"));
    }
    let (_, report) = migrate(json!({ "settings": { "version": 2, "odd": 1 }, "extra": 1 }));
    assert_eq!(report.from_version, "2");
    assert!(mentions(&report.dropped, "Unknown setting \"odd\""));
    assert!(mentions(&report.dropped, "Unknown field \"extra\""));
}

#[test]
fn non_objects_are_rejected() {
    for value in [json!(null), json!([]), json!("x")] {
        let errors = migrate_legacy(&value, Layout::Qwerty).unwrap_err();
        assert_eq!(errors[0].code, ErrorCode::UnrecognizedFormat);
    }
}

#[test]
fn report_stays_bounded() {
    let keys = vec![255; 50_000];
    let (_, report) = migrate(json!({ "groups": [{ "keys": keys }] }));
    assert_eq!(report.dropped.len(), 101);
    assert!(mentions(&report.dropped, "more"));
}

#[test]
fn random_groups_always_yield_a_valid_config() {
    let mut rng = Rng(42);
    for _ in 0..500 {
        let groups: Vec<Value> = (0..rng.below(40))
            .map(|_| {
                let keys: Vec<usize> = (0..rng.below(12)).map(|_| rng.below(300)).collect();
                json!({ "name": " x".repeat(rng.below(30)), "keys": keys })
            })
            .collect();
        for layout in [Layout::Qwerty, Layout::Qwertz, Layout::Azerty] {
            let (config, _) = migrate_legacy(&json!({ "groups": groups }), layout).unwrap();
            assert_eq!(validate(&config), Ok(()));
        }
    }
}
