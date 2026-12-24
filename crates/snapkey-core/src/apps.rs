//! Per-application rules: what applies while a given executable is in the foreground.

use crate::config::{AppAction, Config};
use serde::{Deserialize, Serialize};

/// A note that the publisher of an application prohibits this kind of input assistance.
///
/// For display only. It blocks nothing and has no influence on validation or on
/// [`resolve_app_plan`]; what applies to an application is up to the user's rules.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct ProhibitionAdvisory {
    /// Lowercase executable file name.
    pub exe: &'static str,
    /// Product name.
    pub title: &'static str,
    /// What the publisher prohibits.
    pub reason: &'static str,
}

/// The shipped advisories, see [`ProhibitionAdvisory`].
pub fn list_prohibition_advisories() -> &'static [ProhibitionAdvisory] {
    &[ProhibitionAdvisory {
        exe: "cs2.exe",
        title: "Counter-Strike 2",
        reason: "Counter-Strike 2 prohibits input assistance such as opposing-key resolution. Valve kicks players for it on its official servers.",
    }]
}

/// Why a plan applies.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AppliedKind {
    /// No rule matches: remaps of the active profile, no groups.
    #[default]
    Default,
    /// A user rule assigns a profile.
    Profile,
    /// A user rule blocks the application.
    Blocked,
}

/// What applies to an application and why. Serializes to the `appliedRule` wire shape.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedPlan {
    /// Why this plan applies.
    pub kind: AppliedKind,
    /// The user rule, if one matched.
    pub rule_id: Option<String>,
    /// The profile whose remaps apply; `None` when blocked.
    pub profile_id: Option<String>,
    /// Whether the key groups of that profile apply to live input.
    pub groups_live: bool,
}

/// Decides what applies while `exe` is in the foreground. `None` is an unknown application.
///
/// Only the user's enabled rules count, and the first match wins. `exe` is a file name and
/// compared without regard to case.
pub fn resolve_app_plan(config: &Config, exe: Option<&str>) -> AppliedPlan {
    let exe = exe.map(str::to_lowercase);
    let rule = exe.and_then(|exe| {
        config
            .app_rules
            .iter()
            .find(|r| r.enabled && r.exe.to_lowercase() == exe)
    });
    match rule {
        None => AppliedPlan {
            kind: AppliedKind::Default,
            rule_id: None,
            profile_id: Some(config.active_profile_id.clone()),
            groups_live: false,
        },
        Some(rule) => match rule.action {
            AppAction::Block => AppliedPlan {
                kind: AppliedKind::Blocked,
                rule_id: Some(rule.id.clone()),
                ..AppliedPlan::default()
            },
            AppAction::Profile => AppliedPlan {
                kind: AppliedKind::Profile,
                rule_id: Some(rule.id.clone()),
                profile_id: rule.profile_id.clone(),
                groups_live: rule.apply_groups,
            },
        },
    }
}
