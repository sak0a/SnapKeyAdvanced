//! Keeps `schema/snapkey-config-v4.schema.json` in agreement with `parse_config_text`.

use serde_json::{json, Value};
use snapkey_core::*;

fn schema() -> Value {
    serde_json::from_str(include_str!(
        "../../../schema/snapkey-config-v4.schema.json"
    ))
    .unwrap()
}

fn sample() -> Value {
    let mut value = serde_json::to_value(Config::default()).unwrap();
    value["profiles"][0]["bindings"] = json!([
        { "id": "1", "from": "KeyA", "to": "KeyB", "enabled": true },
        { "id": "2", "from": "KeyB", "to": "KeyA", "enabled": false },
    ]);
    value["appRules"] = json!([
        { "id": "1", "exe": "a.exe", "action": "profile", "profileId": "default",
          "applyGroups": true, "enabled": true },
        { "id": "2", "exe": "b.exe", "action": "block", "applyGroups": false, "enabled": true },
    ]);
    value
}

fn accepted(value: &Value) -> bool {
    matches!(
        parse_config_text(&value.to_string(), Layout::Qwerty),
        ImportResult::Success { .. }
    )
}

#[test]
fn key_codes_match_the_table() {
    let codes: Vec<_> = keys::KEYS.iter().map(|k| k.code).collect();
    assert_eq!(schema()["$defs"]["keyCode"]["enum"], json!(codes));
}

#[test]
fn schema_is_valid_draft_2020_12() {
    assert_eq!(
        schema()["$schema"],
        "https://json-schema.org/draft/2020-12/schema"
    );
    jsonschema::meta::validate(&schema()).unwrap();
}

#[test]
fn schema_and_code_agree_on_edited_values() {
    let validator = jsonschema::validator_for(&schema()).unwrap();
    assert!(validator.is_valid(&sample()) && accepted(&sample()));

    let long = |n: usize| json!("x".repeat(n));
    let profiles = |n: usize| -> Value {
        (0..n)
            .map(|i| {
                let id = if i == 0 {
                    "default".into()
                } else {
                    format!("p{i}")
                };
                json!({ "id": id, "name": "P", "bindings": [], "groups": [] })
            })
            .collect()
    };
    let bindings = |n: usize| -> Value {
        (0..n)
            .map(|i| json!({ "id": i.to_string(), "from": "F1", "to": "F2", "enabled": false }))
            .collect()
    };
    let groups = |n: usize| -> Value {
        keys::KEYS
            .chunks_exact(2)
            .take(n)
            .enumerate()
            .map(|(i, k)| {
                json!({ "id": i.to_string(), "name": "G", "keys": [k[0].code, k[1].code],
                        "resolution": "neutral", "color": 5 })
            })
            .collect()
    };
    let app_rules = |n: usize| -> Value {
        (0..n)
            .map(|i| {
                json!({ "id": i.to_string(), "exe": format!("{i}.exe"), "action": "block",
                        "applyGroups": false, "enabled": true })
            })
            .collect()
    };
    let nine: Vec<_> = keys::KEYS[..9].iter().map(|k| k.code).collect();

    let cases = [
        ("/schemaVersion", json!(3), false),
        ("/schemaVersion", json!("4"), false),
        ("/settings/theme", json!("dark"), true),
        ("/settings/theme", json!("Dark"), false),
        ("/settings/layout", json!("auto"), true),
        ("/settings/layout", json!("qwerty"), true),
        ("/settings/layout", json!("qwertz"), true),
        ("/settings/layout", json!("azerty"), true),
        ("/settings/layout", json!("Auto"), false),
        ("/settings/layout", json!("dvorak"), false),
        ("/settings/closeToTray", json!(1), false),
        ("/settings/startMinimized", json!(true), true),
        ("/settings/reducedMotion", json!("off"), true),
        ("/settings/reducedMotion", json!(false), false),
        ("/settings/diagnosticsEnabled", json!(null), false),
        ("/profiles", profiles(0), false),
        ("/profiles", profiles(32), true),
        ("/profiles", profiles(33), false),
        ("/profiles/0/name", long(40), true),
        ("/profiles/0/name", long(41), false),
        ("/profiles/0/name", json!("é".repeat(40)), true),
        ("/profiles/0/name", json!(""), false),
        ("/profiles/0/name", json!(" x"), false),
        ("/profiles/0/name", json!("x "), false),
        ("/profiles/0/name", json!("x\ny"), true),
        ("/profiles/0/bindings", bindings(128), true),
        ("/profiles/0/bindings", bindings(129), false),
        ("/profiles/0/bindings/0/id", json!(""), false),
        ("/profiles/0/bindings/0/id", long(64), true),
        ("/profiles/0/bindings/0/id", long(65), false),
        ("/profiles/0/bindings/0/from", json!("keya"), false),
        ("/profiles/0/bindings/0/to", json!("Pause"), true),
        ("/profiles/0/bindings/0/enabled", json!("yes"), false),
        ("/profiles/0/groups", groups(32), true),
        ("/profiles/0/groups", groups(33), false),
        ("/profiles/0/groups/0/keys", json!(["KeyA"]), false),
        ("/profiles/0/groups/0/keys", json!(["KeyA", "KeyA"]), false),
        ("/profiles/0/groups/0/keys", json!(nine[..8]), true),
        ("/profiles/0/groups/0/keys", json!(nine), false),
        ("/profiles/0/groups/0/name", json!(" "), false),
        ("/profiles/0/groups/0/resolution", json!("neutral"), true),
        ("/profiles/0/groups/0/resolution", json!("last"), false),
        ("/profiles/0/groups/0/color", json!(5), true),
        ("/profiles/0/groups/0/color", json!(6), false),
        ("/profiles/0/groups/0/color", json!(-1), false),
        ("/profiles/0/groups/0/color", json!(1.5), false),
        ("/appRules", app_rules(0), true),
        ("/appRules", app_rules(64), true),
        ("/appRules", app_rules(65), false),
        ("/appRules", json!(null), false),
        ("/appRules/0/id", json!(""), false),
        ("/appRules/0/id", long(65), false),
        ("/appRules/0/exe", json!("cs2.exe"), true),
        ("/appRules/0/exe", json!("my game-1.0.exe"), true),
        ("/appRules/0/exe", json!("x.exe".repeat(12)), true),
        ("/appRules/0/exe", json!("x.exe".repeat(13)), false),
        ("/appRules/0/exe", json!(""), false),
        ("/appRules/0/exe", json!(".exe"), false),
        ("/appRules/0/exe", json!("Game.exe"), false),
        ("/appRules/0/exe", json!("game"), false),
        ("/appRules/0/exe", json!("a\\game.exe"), false),
        ("/appRules/0/exe", json!("a/game.exe"), false),
        ("/appRules/0/exe", json!("c:game.exe"), false),
        ("/appRules/0/exe", json!(" game.exe"), false),
        ("/appRules/0/exe", json!("a\nb.exe"), false),
        ("/appRules/0/action", json!("block"), false),
        ("/appRules/1/action", json!("profile"), false),
        ("/appRules/0/action", json!("Block"), false),
        ("/appRules/0/profileId", json!(null), false),
        ("/appRules/0/profileId", json!("A"), false),
        ("/appRules/0/applyGroups", json!(false), true),
        ("/appRules/0/applyGroups", json!(1), false),
        ("/appRules/0/enabled", json!("yes"), false),
    ];
    for (path, new, expected) in cases {
        let mut value = sample();
        *value.pointer_mut(path).unwrap() = new.clone();
        assert_eq!(
            validator.is_valid(&value),
            expected,
            "schema: {path} = {new}"
        );
        assert_eq!(accepted(&value), expected, "code: {path} = {new}");
    }
    for id in ["a-1", "A", "", "a b", &"a".repeat(40), &"a".repeat(41)] {
        let mut value = sample();
        value["activeProfileId"] = id.into();
        value["profiles"][0]["id"] = id.into();
        value["appRules"][0]["profileId"] = id.into();
        assert_eq!(validator.is_valid(&value), accepted(&value), "{id:?}");
    }
}

#[test]
fn every_field_but_app_rules_is_required_and_no_other_is_allowed() {
    let validator = jsonschema::validator_for(&schema()).unwrap();
    for path in [
        "",
        "/settings",
        "/profiles/0",
        "/profiles/0/bindings/0",
        "/profiles/0/groups/0",
        "/appRules/0",
        "/appRules/1",
    ] {
        let mut extended = sample();
        extended.pointer_mut(path).unwrap()["extra"] = json!(1);
        assert!(!validator.is_valid(&extended) && !accepted(&extended));

        let base = sample();
        for field in base.pointer(path).unwrap().as_object().unwrap().keys() {
            let mut value = sample();
            let object = value.pointer_mut(path).unwrap().as_object_mut().unwrap();
            object.remove(field);
            let optional = field == "appRules";
            assert_eq!(validator.is_valid(&value), optional, "{path}/{field}");
            assert_eq!(accepted(&value), optional, "{path}/{field}");
        }
    }
}

#[test]
fn cross_item_rules_are_left_to_the_code() {
    // Documented in the schema's $comment; JSON Schema cannot express these.
    let validator = jsonschema::validator_for(&schema()).unwrap();
    for (path, new) in [
        ("/activeProfileId", json!("other")),
        ("/profiles/0/bindings/0/to", json!("KeyA")),
        ("/profiles/0/bindings/1/id", json!("1")),
        ("/profiles/0/groups/1/keys", json!(["KeyA", "KeyS"])),
        ("/appRules/0/profileId", json!("other")),
        ("/appRules/1/id", json!("1")),
        ("/appRules/1/exe", json!("a.exe")),
        ("/appRules/0/exe", json!("\u{c9}.exe")),
    ] {
        let mut value = sample();
        *value.pointer_mut(path).unwrap() = new;
        assert!(validator.is_valid(&value), "{path}");
        assert!(!accepted(&value), "{path}");
    }
}
