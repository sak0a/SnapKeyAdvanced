//! The compiled, platform-neutral input of the live engine.

use crate::apps::{resolve_app_plan, AppliedKind, AppliedPlan};
use crate::config::{Config, Profile, Resolution};
use crate::keys::key_by_code;
use crate::remap::effective_remaps;
use std::collections::BTreeMap;

/// The members of a key group as scancodes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GroupPlan {
    /// Member keys, after remapping.
    pub keys: Vec<u16>,
    /// Resolution mode.
    pub resolution: Resolution,
}

/// The rules of one profile as scancodes, see [`crate::keys::KeyInfo::scancode`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ProfilePlan {
    /// One-to-one `(from, to)` remaps.
    pub remaps: Vec<(u16, u16)>,
    /// Key groups, evaluated on remapped keys.
    pub groups: Vec<GroupPlan>,
}

impl ProfilePlan {
    /// Translates `profile`, leaving its key groups out unless `with_groups`.
    pub fn new(profile: &Profile, with_groups: bool) -> Self {
        let groups = if with_groups {
            &profile.groups[..]
        } else {
            &[]
        };
        Self {
            remaps: effective_remaps(profile),
            groups: groups
                .iter()
                .map(|g| GroupPlan {
                    keys: g
                        .keys
                        .iter()
                        .filter_map(|code| Some(key_by_code(code)?.scancode))
                        .collect(),
                    resolution: g.resolution,
                })
                .collect(),
        }
    }
}

/// What the engine does for one application.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanEntry {
    /// Identifies the entry and says why it applies.
    pub applied: AppliedPlan,
    /// The rules to apply; `None` passes every key through.
    pub profile: Option<ProfilePlan>,
}

/// Everything the live engine needs to know. Two configs that differ only in things without
/// effect on live input, such as names or the theme, compile to equal plans.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EnginePlan {
    /// Applies to applications without an entry in `apps` and to unknown ones.
    pub default: PlanEntry,
    /// Entries by lowercase executable name.
    pub apps: BTreeMap<String, PlanEntry>,
}

impl EnginePlan {
    /// Compiles a validated config, for the rules of all applications. Agrees with
    /// [`resolve_app_plan`] for every executable.
    pub fn from_config(config: &Config) -> Self {
        let entry = |exe: Option<&str>| {
            let applied = resolve_app_plan(config, exe);
            let profile = (applied.kind != AppliedKind::Blocked).then(|| {
                let profile = applied
                    .profile_id
                    .as_deref()
                    .and_then(|id| config.profile(id));
                profile
                    .map(|p| ProfilePlan::new(p, applied.groups_live))
                    .unwrap_or_default()
            });
            PlanEntry { applied, profile }
        };
        Self {
            default: entry(None),
            apps: config
                .app_rules
                .iter()
                .filter(|r| r.enabled)
                .map(|r| {
                    let exe = r.exe.to_lowercase();
                    let entry = entry(Some(&exe));
                    (exe, entry)
                })
                .collect(),
        }
    }

    /// The same remaps for every application.
    pub fn from_remaps(remaps: &[(u16, u16)]) -> Self {
        Self {
            default: PlanEntry {
                applied: AppliedPlan::default(),
                profile: Some(ProfilePlan {
                    remaps: remaps.to_vec(),
                    groups: Vec::new(),
                }),
            },
            apps: BTreeMap::new(),
        }
    }

    /// The entry for a lowercase executable name; `None` is an unknown application.
    pub fn entry(&self, exe: Option<&str>) -> &PlanEntry {
        exe.and_then(|exe| self.apps.get(exe))
            .unwrap_or(&self.default)
    }
}
