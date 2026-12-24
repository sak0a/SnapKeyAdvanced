mod common;

use common::{binding, group, Rng};
use snapkey_core::config::*;
use snapkey_core::*;

/// Applies `edit` to the default config and returns `(code, path)` of each error.
fn errors(edit: impl FnOnce(&mut Config)) -> Vec<(ErrorCode, String)> {
    let mut config = Config::default();
    edit(&mut config);
    let list = validate(&config).err().unwrap_or_default();
    assert!(list.iter().all(|e| !e.message.is_empty()));
    list.into_iter().map(|e| (e.code, e.path)).collect()
}

fn one(code: ErrorCode, path: &str) -> Vec<(ErrorCode, String)> {
    vec![(code, path.to_string())]
}

fn import_errors(text: &str) -> Vec<(ErrorCode, String)> {
    match parse_config_text(text, Layout::Qwerty) {
        ImportResult::Failure { errors } => errors.into_iter().map(|e| (e.code, e.path)).collect(),
        ok => panic!("expected failure, got {ok:?}"),
    }
}

#[test]
fn default_matches_the_contract() {
    let expected = serde_json::json!({
        "schemaVersion": 4,
        "activeProfileId": "default",
        "settings": {
            "theme": "system", "layout": "auto", "closeToTray": true,
            "startMinimized": false, "reducedMotion": "system", "diagnosticsEnabled": false
        },
        "profiles": [{
            "id": "default", "name": "Default", "bindings": [],
            "groups": [
                { "id": "horizontal", "name": "Horizontal", "keys": ["KeyA", "KeyD"],
                  "resolution": "lastInput", "color": 0 },
                { "id": "vertical", "name": "Vertical", "keys": ["KeyW", "KeyS"],
                  "resolution": "lastInput", "color": 1 }
            ]
        }],
        "appRules": []
    });
    assert_eq!(serde_json::to_value(Config::default()).unwrap(), expected);
    assert_eq!(validate(&Config::default()), Ok(()));
}

#[test]
fn concrete_layouts_still_load() {
    for (name, setting, layout) in [
        ("qwerty", LayoutSetting::Qwerty, Layout::Qwerty),
        ("qwertz", LayoutSetting::Qwertz, Layout::Qwertz),
        ("azerty", LayoutSetting::Azerty, Layout::Azerty),
    ] {
        let mut value = serde_json::to_value(Config::default()).unwrap();
        value["settings"]["layout"] = name.into();
        let ImportResult::Success { config, .. } =
            parse_config_text(&value.to_string(), Layout::Qwerty)
        else {
            panic!("{name}");
        };
        assert_eq!(config.settings.layout, setting);
        assert_eq!(serde_json::to_value(&config).unwrap(), value);
        for detected in [None, Some(Layout::Qwertz), Some(Layout::Azerty)] {
            assert_eq!(setting.resolve(detected), layout);
        }
    }
}

#[test]
fn auto_layout_follows_detection() {
    let auto = LayoutSetting::default();
    assert_eq!(auto, LayoutSetting::Auto);
    assert_eq!(auto.resolve(Some(Layout::Azerty)), Layout::Azerty);
    assert_eq!(auto.resolve(None), Layout::Qwerty);
}

#[test]
fn layout_families_are_told_apart_by_letters() {
    let classify = |q, w, y, z| {
        classify_layout_family(|code| match code {
            "KeyQ" => q,
            "KeyW" => w,
            "KeyY" => y,
            "KeyZ" => z,
            _ => None,
        })
    };
    for (legends, family) in [
        (["q", "w", "y", "z"], Some(Layout::Qwerty)),
        (["Q", "W", "Z", "Y"], Some(Layout::Qwertz)),
        (["A", "Z", "Y", "W"], Some(Layout::Azerty)),
        (["'", ",", "f", ";"], None),
        (["й", "ц", "н", "я"], None),
        (["q", "w", "j", "z"], None),
    ] {
        let [q, w, y, z] = legends.map(Some);
        assert_eq!(classify(q, w, y, z), family, "{legends:?}");
    }
    assert_eq!(classify(None, None, None, None), None);
    assert_eq!(classify(Some("q"), Some("w"), Some("y"), None), None);
}

#[test]
fn schema_version_and_active_profile() {
    assert_eq!(
        errors(|c| c.schema_version = 5),
        one(ErrorCode::UnsupportedSchemaVersion, "/schemaVersion")
    );
    assert_eq!(
        errors(|c| c.active_profile_id = "nope".into()),
        one(ErrorCode::ActiveProfileNotFound, "/activeProfileId")
    );
}

#[test]
fn profile_count_limits() {
    assert_eq!(
        errors(|c| c.profiles.clear()),
        vec![
            (ErrorCode::ActiveProfileNotFound, "/activeProfileId".into()),
            (ErrorCode::NoProfiles, "/profiles".into())
        ]
    );
    let fill = |c: &mut Config, n: usize| {
        while c.profiles.len() < n {
            let mut p = c.profiles[0].clone();
            p.id = format!("p{}", c.profiles.len());
            c.profiles.push(p);
        }
    };
    assert!(errors(|c| fill(c, MAX_PROFILES)).is_empty());
    assert_eq!(
        errors(|c| fill(c, MAX_PROFILES + 1)),
        one(ErrorCode::TooManyProfiles, "/profiles")
    );
}

#[test]
fn profile_ids() {
    for bad in ["", "Default", "a b", "a_b", "é", &"a".repeat(41)] {
        assert_eq!(
            errors(|c| {
                c.active_profile_id = bad.into();
                c.profiles[0].id = bad.into();
            }),
            one(ErrorCode::InvalidId, "/profiles/0/id"),
            "{bad:?}"
        );
    }
    assert!(errors(|c| {
        c.active_profile_id = "a".repeat(40);
        c.profiles[0].id = "a".repeat(40);
    })
    .is_empty());
    assert_eq!(
        errors(|c| c.profiles.push(c.profiles[0].clone())),
        one(ErrorCode::DuplicateId, "/profiles/1/id")
    );
}

#[test]
fn names() {
    for bad in ["", " ", " x", "x ", "x\n", &"é".repeat(41)] {
        assert_eq!(
            errors(|c| c.profiles[0].name = bad.into()),
            one(ErrorCode::InvalidName, "/profiles/0/name"),
            "{bad:?}"
        );
        assert_eq!(
            errors(|c| c.profiles[0].groups[1].name = bad.into()),
            one(ErrorCode::InvalidName, "/profiles/0/groups/1/name"),
            "{bad:?}"
        );
    }
    assert!(errors(|c| c.profiles[0].name = "é".repeat(40)).is_empty());
}

#[test]
fn bindings() {
    let with = |list: Vec<Binding>| errors(|c| c.profiles[0].bindings = list);
    // Swap, chain and shared target are all valid.
    assert!(with(vec![
        binding("1", "KeyA", "KeyB"),
        binding("2", "KeyB", "KeyA"),
        binding("3", "KeyC", "KeyA"),
    ])
    .is_empty());
    assert_eq!(
        with(vec![binding("1", "KeyA", "KeyA")]),
        one(ErrorCode::SelfBinding, "/profiles/0/bindings/0/to")
    );
    assert_eq!(
        with(vec![
            binding("1", "KeyA", "KeyB"),
            binding("2", "KeyA", "KeyC")
        ]),
        one(ErrorCode::DuplicateBinding, "/profiles/0/bindings/1/from")
    );
    let disabled = Binding {
        enabled: false,
        ..binding("2", "KeyA", "KeyC")
    };
    assert!(with(vec![binding("1", "KeyA", "KeyB"), disabled]).is_empty());
    assert_eq!(
        with(vec![binding("1", "Nope", "KeyÄ")]),
        vec![
            (ErrorCode::UnknownKey, "/profiles/0/bindings/0/from".into()),
            (ErrorCode::UnknownKey, "/profiles/0/bindings/0/to".into())
        ]
    );
    assert_eq!(
        with(vec![
            binding("1", "KeyA", "KeyB"),
            binding("1", "KeyC", "KeyD")
        ]),
        one(ErrorCode::DuplicateId, "/profiles/0/bindings/1/id")
    );
    for bad in [String::new(), "x".repeat(65)] {
        assert_eq!(
            with(vec![binding(&bad, "KeyA", "KeyB")]),
            one(ErrorCode::InvalidId, "/profiles/0/bindings/0/id")
        );
    }
}

#[test]
fn binding_and_group_count_limits() {
    let many = |n: usize| -> Vec<Binding> {
        (0..n)
            .map(|i| Binding {
                enabled: false,
                ..binding(&i.to_string(), "KeyA", "KeyB")
            })
            .collect()
    };
    assert!(errors(|c| c.profiles[0].bindings = many(MAX_BINDINGS)).is_empty());
    assert_eq!(
        errors(|c| c.profiles[0].bindings = many(MAX_BINDINGS + 1)),
        one(ErrorCode::TooManyBindings, "/profiles/0/bindings")
    );
    let groups = |n: usize| -> Vec<KeyGroup> {
        keys::KEYS
            .chunks_exact(2)
            .take(n)
            .enumerate()
            .map(|(i, k)| group(&i.to_string(), &[k[0].code, k[1].code], Resolution::Neutral))
            .collect()
    };
    assert!(errors(|c| c.profiles[0].groups = groups(MAX_GROUPS)).is_empty());
    assert_eq!(
        errors(|c| c.profiles[0].groups = groups(MAX_GROUPS + 1)),
        one(ErrorCode::TooManyGroups, "/profiles/0/groups")
    );
}

#[test]
fn groups() {
    let with = |list: Vec<KeyGroup>| errors(|c| c.profiles[0].groups = list);
    let g = |id: &str, keys: &[&str]| group(id, keys, Resolution::LastInput);
    assert_eq!(
        with(vec![g("a", &["KeyA"])]),
        one(ErrorCode::TooFewGroupKeys, "/profiles/0/groups/0/keys")
    );
    let codes: Vec<_> = keys::KEYS.iter().map(|k| k.code).collect();
    assert!(with(vec![g("a", &codes[..8])]).is_empty());
    assert_eq!(
        with(vec![g("a", &codes[..9])]),
        one(ErrorCode::TooManyGroupKeys, "/profiles/0/groups/0/keys")
    );
    assert_eq!(
        with(vec![g("a", &["KeyA", "KeyA"])]),
        one(ErrorCode::DuplicateGroupKey, "/profiles/0/groups/0/keys/1")
    );
    assert_eq!(
        with(vec![g("a", &["KeyA", "KeyD"]), g("b", &["KeyW", "KeyA"])]),
        one(
            ErrorCode::KeyInMultipleGroups,
            "/profiles/0/groups/1/keys/1"
        )
    );
    assert_eq!(
        with(vec![g("a", &["KeyA", "Nope"])]),
        one(ErrorCode::UnknownKey, "/profiles/0/groups/0/keys/1")
    );
    assert_eq!(
        with(vec![g("a", &["KeyA", "KeyD"]), g("a", &["KeyW", "KeyS"])]),
        one(ErrorCode::DuplicateId, "/profiles/0/groups/1/id")
    );
    assert_eq!(
        errors(|c| c.profiles[0].groups[0].color = 6),
        one(ErrorCode::InvalidColor, "/profiles/0/groups/0/color")
    );
}

#[test]
fn scopes_are_per_profile() {
    // The same binding/group ids and grouped keys may recur in another profile.
    assert!(errors(|c| {
        c.profiles[0].bindings = vec![binding("1", "KeyA", "KeyB")];
        let mut other = c.profiles[0].clone();
        other.id = "other".into();
        c.profiles.push(other);
    })
    .is_empty());
}

#[test]
fn validate_profile_uses_relative_paths() {
    let p = common::profile(vec![binding("1", "KeyA", "KeyA")], vec![]);
    let errors = validate_profile(&p).unwrap_err();
    assert_eq!(errors[0].path, "/bindings/0/to");
}

#[test]
fn import_round_trip_and_wire_shape() {
    let text = to_pretty_json(&Config::default());
    assert!(text.ends_with("}\n"));
    for text in [text.clone(), format!("\u{feff}{text}")] {
        let result = parse_config_text(&text, Layout::Azerty);
        assert_eq!(
            result,
            ImportResult::Success {
                config: Config::default(),
                migration: None
            }
        );
        let wire = serde_json::to_value(&result).unwrap();
        assert_eq!(wire["ok"], true);
        assert!(wire["migration"].is_null());
        assert_eq!(wire["config"]["schemaVersion"], 4);
    }
    let wire = serde_json::to_value(parse_config_text("{", Layout::Qwerty)).unwrap();
    assert_eq!(wire["ok"], false);
    assert_eq!(wire["errors"][0]["code"], "invalid_json");
    assert_eq!(wire["errors"][0]["path"], "");
    assert_eq!(wire.as_object().unwrap().len(), 2);
}

#[test]
fn import_reports_structural_errors_with_paths() {
    let edit = |edit: &dyn Fn(&mut serde_json::Value)| {
        let mut value = serde_json::to_value(Config::default()).unwrap();
        edit(&mut value);
        import_errors(&value.to_string())
    };
    assert_eq!(
        edit(&|v| v["extra"] = 1.into()),
        one(ErrorCode::UnknownField, "/extra")
    );
    assert_eq!(
        edit(&|v| v["profiles"][0]["groups"][1]["a/b~c"] = 1.into()),
        one(ErrorCode::UnknownField, "/profiles/0/groups/1/a~1b~0c")
    );
    assert_eq!(
        edit(&|v| v["settings"]["theme"] = "pink".into()),
        one(ErrorCode::InvalidValue, "/settings/theme")
    );
    assert_eq!(
        edit(&|v| v["profiles"][0]["groups"][0]["color"] = (-1).into()),
        one(ErrorCode::InvalidValue, "/profiles/0/groups/0/color")
    );
    assert_eq!(
        edit(&|v| {
            v["settings"].as_object_mut().unwrap().remove("layout");
        }),
        one(ErrorCode::MissingField, "/settings")
    );
    assert_eq!(
        edit(&|v| {
            v.as_object_mut().unwrap().remove("schemaVersion");
        }),
        one(ErrorCode::MissingField, "")
    );
    assert_eq!(
        edit(&|v| v["schemaVersion"] = 5.into()),
        one(ErrorCode::UnsupportedSchemaVersion, "/schemaVersion")
    );
    assert_eq!(
        edit(&|v| v["schemaVersion"] = "4".into()),
        one(ErrorCode::UnsupportedSchemaVersion, "/schemaVersion")
    );
    assert_eq!(
        edit(&|v| v["activeProfileId"] = "x".into()),
        one(ErrorCode::ActiveProfileNotFound, "/activeProfileId")
    );
    let duplicate = to_pretty_json(&Config::default()).replacen('{', "{\"schemaVersion\": 4,", 1);
    assert_eq!(import_errors(&duplicate)[0].0, ErrorCode::InvalidValue);
}

#[test]
fn import_rejects_hostile_text() {
    assert_eq!(
        import_errors(&" ".repeat(MAX_CONFIG_BYTES + 1)),
        one(ErrorCode::FileTooLarge, "")
    );
    for text in ["", "\0", "{]", "{} {}", "nul", "\"\\ud800\"", "1e999"] {
        assert_eq!(
            import_errors(text),
            one(ErrorCode::InvalidJson, ""),
            "{text}"
        );
    }
    assert_eq!(
        import_errors(&"[".repeat(500_000)),
        one(ErrorCode::InvalidJson, "")
    );
    for text in ["null", "[]", "3", "{}", "{\"foo\":1}"] {
        assert_eq!(
            import_errors(text),
            one(ErrorCode::UnrecognizedFormat, ""),
            "{text}"
        );
    }
}

#[test]
fn error_text_stays_bounded() {
    let huge = "K".repeat(500_000);
    let mut config = Config::default();
    config.profiles[0].bindings = vec![binding("1", &huge, "KeyA")];
    config.active_profile_id = huge.clone();
    for text in [
        to_pretty_json(&config),
        format!("{{\"schemaVersion\":4,\"{huge}\":1}}"),
        format!("{{\"schemaVersion\":\"{huge}\"}}"),
    ] {
        match parse_config_text(&text, Layout::Qwerty) {
            ImportResult::Failure { errors } => {
                assert!(errors
                    .iter()
                    .all(|e| e.message.len() < 400 && e.path.len() < 200));
            }
            ok => panic!("{ok:?}"),
        }
    }
}

#[test]
fn mutated_text_never_panics_and_success_implies_valid() {
    let sources = [
        to_pretty_json(&Config::default()).into_bytes(),
        include_bytes!("../../../legacy/config.json").to_vec(),
    ];
    let junk = b"{}[]\",:0123456789-eE.\\ntrue\xC3\xA9 ";
    let mut rng = Rng(0x5EED);
    let (mut accepted, mut rejected) = (0, 0);
    for round in 0..6000 {
        let mut bytes = sources[round % 2].clone();
        for _ in 0..=rng.below(3) {
            let at = rng.below(bytes.len());
            match rng.below(4) {
                0 => bytes[at] = junk[rng.below(junk.len())],
                1 => bytes.insert(at, junk[rng.below(junk.len())]),
                2 => bytes.truncate(at.max(1)),
                _ => {
                    let end = (at + rng.below(40)).min(bytes.len());
                    let cut: Vec<u8> = bytes.drain(at..end).collect();
                    if bytes.is_empty() {
                        bytes = cut;
                    }
                }
            }
        }
        match parse_config_text(&String::from_utf8_lossy(&bytes), Layout::Qwertz) {
            ImportResult::Success { config, .. } => {
                accepted += 1;
                assert_eq!(validate(&config), Ok(()));
            }
            ImportResult::Failure { errors } => {
                rejected += 1;
                assert!(!errors.is_empty());
            }
        }
    }
    assert!(accepted > 50 && rejected > 50, "{accepted}/{rejected}");
}

#[test]
fn effective_remaps_uses_enabled_bindings_only() {
    let mut p = common::profile(
        vec![
            binding("1", "KeyA", "KeyB"),
            binding("2", "KeyB", "KeyA"),
            binding("3", "CapsLock", "ControlRight"),
            Binding {
                enabled: false,
                ..binding("4", "KeyC", "KeyD")
            },
        ],
        vec![],
    );
    let expected = vec![(0x1E, 0x30), (0x30, 0x1E), (0x3A, 0xE01D)];
    assert_eq!(effective_remaps(&p), expected);

    // Groups never influence the live list.
    p.groups = vec![group("g", &["KeyA", "KeyB"], Resolution::Neutral)];
    assert_eq!(effective_remaps(&p), expected);

    // Unvalidated input degrades safely.
    p.bindings.extend([
        binding("5", "KeyA", "KeyZ"),
        binding("6", "KeyE", "KeyE"),
        binding("7", "Nope", "KeyE"),
    ]);
    assert_eq!(effective_remaps(&p), expected);
}

fn rule(id: &str, exe: &str, profile_id: Option<&str>) -> AppRule {
    AppRule {
        id: id.into(),
        exe: exe.into(),
        action: match profile_id {
            Some(_) => AppAction::Profile,
            None => AppAction::Block,
        },
        profile_id: profile_id.map(String::from),
        apply_groups: false,
        enabled: true,
    }
}

#[test]
fn app_rules() {
    let with = |list: Vec<AppRule>| errors(|c| c.app_rules = list);
    // Any executable can be given a profile, also one with an advisory.
    let mut list: Vec<_> = list_prohibition_advisories()
        .iter()
        .map(|a| rule(a.exe, a.exe, Some("default")))
        .collect();
    list.push(rule("1", "my game \u{e9}.exe", Some("default")));
    list.push(rule("2", "b.exe", None));
    assert!(with(list).is_empty());

    for exe in [
        "",
        ".exe",
        "game",
        "game.com",
        "Game.exe",
        "game.EXE",
        "\u{c9}.exe",
        "c:\\game.exe",
        "a/game.exe",
        "c:game.exe",
        " game.exe",
        "game.exe ",
        "ga\nme.exe",
        "g*.exe",
        &format!("{}.exe", "a".repeat(61)),
    ] {
        assert_eq!(
            with(vec![rule("1", exe, None)]),
            one(ErrorCode::InvalidExe, "/appRules/0/exe"),
            "{exe:?}"
        );
    }
    assert!(with(vec![rule("1", &format!("{}.exe", "a".repeat(60)), None)]).is_empty());

    let mut twice = vec![
        rule("1", "a.exe", None),
        rule("2", "a.exe", Some("default")),
    ];
    assert_eq!(
        with(twice.clone()),
        one(ErrorCode::DuplicateExe, "/appRules/1/exe")
    );
    twice[0].enabled = false;
    assert!(with(twice).is_empty());
    assert_eq!(
        with(vec![rule("1", "a.exe", None), rule("1", "b.exe", None)]),
        one(ErrorCode::DuplicateId, "/appRules/1/id")
    );
    assert_eq!(
        with(vec![rule("", "a.exe", None)]),
        one(ErrorCode::InvalidId, "/appRules/0/id")
    );

    let at = "/appRules/0/profileId";
    assert_eq!(
        with(vec![rule("1", "a.exe", Some("nope"))]),
        one(ErrorCode::ProfileNotFound, at)
    );
    let mut missing = rule("1", "a.exe", None);
    missing.action = AppAction::Profile;
    assert_eq!(with(vec![missing]), one(ErrorCode::ProfileRequired, at));
    let mut extra = rule("1", "a.exe", Some("default"));
    extra.action = AppAction::Block;
    assert_eq!(with(vec![extra]), one(ErrorCode::ProfileNotAllowed, at));
}

#[test]
fn app_rule_count_limit() {
    let many = |n: usize| -> Vec<_> {
        (0..n)
            .map(|i| rule(&i.to_string(), &format!("{i}.exe"), None))
            .collect()
    };
    assert!(errors(|c| c.app_rules = many(MAX_APP_RULES)).is_empty());
    assert_eq!(
        errors(|c| c.app_rules = many(MAX_APP_RULES + 1)),
        one(ErrorCode::TooManyAppRules, "/appRules")
    );
}

#[test]
fn app_rules_wire_shape_and_older_files() {
    let mut config = Config::default();
    let mut old = serde_json::to_value(&config).unwrap();
    old.as_object_mut().unwrap().remove("appRules");
    let ImportResult::Success { config: loaded, .. } =
        parse_config_text(&old.to_string(), Layout::Qwerty)
    else {
        panic!("a file without appRules must load");
    };
    assert_eq!(loaded, config);

    config.app_rules = vec![
        rule("1", "a.exe", None),
        AppRule {
            apply_groups: true,
            ..rule("2", "b.exe", Some("default"))
        },
    ];
    let wire = serde_json::to_value(&config).unwrap();
    assert_eq!(
        wire["appRules"],
        serde_json::json!([
            { "id": "1", "exe": "a.exe", "action": "block", "applyGroups": false, "enabled": true },
            { "id": "2", "exe": "b.exe", "action": "profile", "profileId": "default",
              "applyGroups": true, "enabled": true },
        ])
    );
    let ImportResult::Success { config: loaded, .. } =
        parse_config_text(&to_pretty_json(&config), Layout::Qwerty)
    else {
        panic!("round trip failed");
    };
    assert_eq!(loaded, config);
}
