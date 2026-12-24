use snapkey_core::keys::key_by_code;
use snapkey_core::*;

fn rule(id: &str, exe: &str, profile_id: Option<&str>, apply_groups: bool) -> AppRule {
    AppRule {
        id: id.into(),
        exe: exe.into(),
        action: match profile_id {
            Some(_) => AppAction::Profile,
            None => AppAction::Block,
        },
        profile_id: profile_id.map(String::from),
        apply_groups,
        enabled: true,
    }
}

/// The active profile maps F1 to F2, the profile `game` maps F3 to F4. Both have two groups.
fn config() -> Config {
    let mut config = Config::default();
    let binding = |from: &str, to: &str| Binding {
        id: "1".into(),
        from: from.into(),
        to: to.into(),
        enabled: true,
    };
    let mut game = config.profiles[0].clone();
    game.id = "game".into();
    game.bindings = vec![binding("F3", "F4")];
    config.profiles[0].bindings = vec![binding("F1", "F2")];
    config.profiles.push(game);
    config.app_rules = vec![
        AppRule {
            enabled: false,
            ..rule("off", "a.exe", None, false)
        },
        rule("groups", "a.exe", Some("game"), true),
        rule("remaps", "b.exe", Some("game"), false),
        rule("block", "c.exe", None, true),
        AppRule {
            enabled: false,
            ..rule("off2", "d.exe", Some("game"), true)
        },
    ];
    assert_eq!(validate(&config), Ok(()));
    config
}

fn plan(kind: AppliedKind, rule: Option<&str>, profile: Option<&str>, groups: bool) -> AppliedPlan {
    AppliedPlan {
        kind,
        rule_id: rule.map(String::from),
        profile_id: profile.map(String::from),
        groups_live: groups,
    }
}

#[test]
fn rules_decide_and_everything_else_gets_the_default() {
    let config = config();
    let default = plan(AppliedKind::Default, None, Some("default"), false);
    let groups = plan(AppliedKind::Profile, Some("groups"), Some("game"), true);
    let remaps = plan(AppliedKind::Profile, Some("remaps"), Some("game"), false);
    let blocked = plan(AppliedKind::Blocked, Some("block"), None, false);
    for (exe, expected) in [
        (None, &default),
        (Some("other.exe"), &default),
        (Some("d.exe"), &default),
        (Some("a.exe"), &groups),
        (Some("A.EXE"), &groups),
        (Some("b.exe"), &remaps),
        (Some("c.exe"), &blocked),
        (Some("C.exe"), &blocked),
    ] {
        assert_eq!(&resolve_app_plan(&config, exe), expected, "{exe:?}");
    }
}

#[test]
fn advisories_have_no_effect() {
    let mut config = config();
    for advisory in list_prohibition_advisories() {
        assert_eq!(advisory.exe, advisory.exe.to_lowercase());
        assert!(advisory.exe.ends_with(".exe") && !advisory.reason.is_empty());
        let applied = resolve_app_plan(&config, Some(advisory.exe));
        assert_eq!(applied.kind, AppliedKind::Default);
        config.app_rules = vec![rule("x", advisory.exe, Some("game"), true)];
        assert_eq!(validate(&config), Ok(()));
        let applied = resolve_app_plan(&config, Some(advisory.exe));
        assert_eq!(
            applied,
            plan(AppliedKind::Profile, Some("x"), Some("game"), true)
        );
    }
}

#[test]
fn engine_plan_agrees_with_the_rules() {
    let config = config();
    let compiled = EnginePlan::from_config(&config);
    let sc = |code: &str| key_by_code(code).unwrap().scancode;
    for exe in [
        None,
        Some("a.exe"),
        Some("b.exe"),
        Some("c.exe"),
        Some("d.exe"),
    ] {
        let entry = compiled.entry(exe);
        assert_eq!(entry.applied, resolve_app_plan(&config, exe));
        let (remap, groups) = match exe {
            Some("a.exe") => ((sc("F3"), sc("F4")), 2),
            Some("b.exe") => ((sc("F3"), sc("F4")), 0),
            Some("c.exe") => {
                assert_eq!(entry.profile, None);
                continue;
            }
            _ => ((sc("F1"), sc("F2")), 0),
        };
        let profile = entry.profile.as_ref().unwrap();
        assert_eq!(profile.remaps, [remap], "{exe:?}");
        assert_eq!(profile.groups.len(), groups, "{exe:?}");
    }
    // Things without effect on live input do not change the plan.
    let mut renamed = config.clone();
    renamed.profiles[0].name = "Other".into();
    renamed.profiles[0].groups.clear();
    renamed.settings.theme = Theme::Dark;
    assert_eq!(EnginePlan::from_config(&renamed), compiled);
}

#[test]
fn applied_plan_wire_shape() {
    assert_eq!(
        serde_json::to_value(plan(AppliedKind::Profile, Some("r"), Some("p"), true)).unwrap(),
        serde_json::json!({
            "kind": "profile", "ruleId": "r", "profileId": "p", "groupsLive": true
        })
    );
    assert_eq!(
        serde_json::to_value(plan(AppliedKind::Blocked, Some("r"), None, false)).unwrap(),
        serde_json::json!({
            "kind": "blocked", "ruleId": "r", "profileId": null, "groupsLive": false
        })
    );
}
