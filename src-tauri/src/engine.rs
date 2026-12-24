//! The session engine as the app sees it: consent, IPC status and config changes.

use std::sync::mpsc;

use serde::Serialize;
use snapkey_core::{AppliedPlan, Config, EnginePlan};
use snapkey_platform::{EngineOptions, EngineSnapshot, ForegroundChange, RemapEngine};

use crate::error::{AppError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EngineState {
    Stopped,
    Running,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub state: EngineState,
    pub active_bindings: usize,
    pub last_error: Option<String>,
    /// Lowercase file name of the foreground application; `null` when stopped or unknown.
    pub foreground_exe: Option<String>,
    /// Which plan entry applies to the foreground application and why. The default entry
    /// (`kind: "default"`, nulls, `groupsLive: false`) while stopped.
    pub applied_rule: AppliedPlan,
    pub stats: EngineStats,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStats {
    pub events_seen: u64,
    pub events_remapped: u64,
    pub avg_hook_micros: Option<f64>,
    pub max_hook_micros: Option<f64>,
}

impl EngineStatus {
    /// Whether anything but the counters differs.
    pub fn differs_from(&self, other: &Self) -> bool {
        (
            self.state,
            self.active_bindings,
            &self.last_error,
            &self.foreground_exe,
            &self.applied_rule,
        ) != (
            other.state,
            other.active_bindings,
            &other.last_error,
            &other.foreground_exe,
            &other.applied_rule,
        )
    }
}

/// What the app last asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Stopped,
    Started,
    Failed,
}

/// What the engine was last given. A plan compiled from the whole config, so app rules and
/// live key groups follow the foreground application, plus the options fixed at start.
#[derive(Debug, Clone, PartialEq)]
struct Setup {
    plan: EnginePlan,
    options: EngineOptions,
}

impl Setup {
    fn of(config: &Config) -> Self {
        Self {
            plan: EnginePlan::from_config(config),
            options: EngineOptions {
                diagnostics: config.settings.diagnostics_enabled,
            },
        }
    }
}

pub struct Engine {
    inner: RemapEngine,
    phase: Phase,
    applied: Setup,
    /// The user agreed to live remapping since the app started. Never persisted.
    consent: bool,
}

impl Engine {
    pub fn new() -> Self {
        Self {
            inner: RemapEngine::new(),
            phase: Phase::Stopped,
            applied: Setup::of(&Config::default()),
            consent: false,
        }
    }

    /// Where the shell listens for foreground-application changes while the engine runs. Subscribe
    /// once at startup and receive on a dedicated thread; the subscription survives restarts.
    pub fn foreground_changes(&self) -> mpsc::Receiver<ForegroundChange> {
        self.inner.foreground_changes()
    }

    pub fn has_consent(&self) -> bool {
        self.consent
    }

    pub fn is_running(&self) -> bool {
        self.inner.status().running
    }

    pub fn give_consent(&mut self) {
        self.consent = true;
    }

    /// Starts remapping with the active profile. Refuses without consent.
    pub fn start(&mut self, config: &Config) -> Result<()> {
        if !self.consent {
            return Err(AppError::consent_required());
        }
        if self.is_running() {
            self.config_changed(config);
            return Ok(());
        }
        self.run(Setup::of(config))
    }

    pub fn stop(&mut self) {
        self.inner.stop();
        self.phase = Phase::Stopped;
    }

    /// Applies a changed config if the engine runs. Failures show up in the status.
    pub fn config_changed(&mut self, config: &Config) {
        let setup = Setup::of(config);
        // An update releases held keys, so unrelated changes must not cause one.
        if !self.is_running() || setup == self.applied {
            return;
        }
        if setup.options == self.applied.options {
            if self.inner.update_plan(&setup.plan).is_ok() {
                self.applied = setup;
            }
        } else {
            self.inner.stop();
            let _ = self.run(setup);
        }
    }

    fn run(&mut self, setup: Setup) -> Result<()> {
        let result = self.inner.start_plan(&setup.plan, setup.options);
        self.phase = match result {
            Ok(()) => Phase::Started,
            Err(_) => Phase::Failed,
        };
        self.applied = setup;
        Ok(result?)
    }

    pub fn status(&self) -> EngineStatus {
        to_status(self.phase, self.inner.status())
    }
}

fn to_status(phase: Phase, s: EngineSnapshot) -> EngineStatus {
    EngineStatus {
        state: match phase {
            _ if s.running => EngineState::Running,
            Phase::Stopped => EngineState::Stopped,
            // Started but not running: the hook thread died.
            Phase::Started | Phase::Failed => EngineState::Error,
        },
        active_bindings: if s.running { s.active_bindings } else { 0 },
        last_error: s.last_error,
        // The foreground application and applied rule are only meaningful while running.
        foreground_exe: if s.running { s.foreground_exe } else { None },
        applied_rule: if s.running {
            s.applied.unwrap_or_default()
        } else {
            AppliedPlan::default()
        },
        stats: EngineStats {
            events_seen: s.events_seen,
            events_remapped: s.events_remapped,
            avg_hook_micros: s.avg_hook_micros,
            max_hook_micros: s.max_hook_micros,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn does_not_start_without_consent() {
        let mut engine = Engine::new();
        let error = engine.start(&Config::default()).unwrap_err();
        assert_eq!(error.code, "consentRequired");
        assert_eq!(engine.status().state, EngineState::Stopped);
    }

    #[test]
    fn config_changes_do_not_start_the_engine() {
        let mut engine = Engine::new();
        engine.give_consent();
        engine.config_changed(&Config::default());
        assert!(!engine.is_running());
    }

    #[test]
    fn state_depends_on_what_was_requested() {
        let state = |phase, running| {
            let snapshot = EngineSnapshot {
                running,
                active_bindings: 3,
                ..EngineSnapshot::default()
            };
            let status = to_status(phase, snapshot);
            (status.state, status.active_bindings)
        };
        assert_eq!(state(Phase::Started, true), (EngineState::Running, 3));
        assert_eq!(state(Phase::Started, false), (EngineState::Error, 0));
        assert_eq!(state(Phase::Failed, false), (EngineState::Error, 0));
        assert_eq!(state(Phase::Stopped, false), (EngineState::Stopped, 0));
    }

    #[test]
    fn wire_shape() {
        assert_eq!(
            serde_json::to_value(Engine::new().status()).unwrap(),
            serde_json::json!({
                "state": "stopped",
                "activeBindings": 0,
                "lastError": null,
                "foregroundExe": null,
                "appliedRule": {
                    "kind": "default",
                    "ruleId": null,
                    "profileId": null,
                    "groupsLive": false
                },
                "stats": {
                    "eventsSeen": 0,
                    "eventsRemapped": 0,
                    "avgHookMicros": null,
                    "maxHookMicros": null
                }
            })
        );
    }

    #[test]
    fn plan_follows_app_rules() {
        use serde_json::json;
        use snapkey_core::{parse_config_text, ImportResult, Layout};

        // A config with a block rule compiles to a plan with an entry for that exe.
        let mut value = serde_json::to_value(Config::default()).unwrap();
        value["appRules"] = json!([{
            "id": "r1",
            "exe": "game.exe",
            "action": "profile",
            "profileId": "default",
            "applyGroups": true,
            "enabled": true,
        }]);
        let config = match parse_config_text(&value.to_string(), Layout::default()) {
            ImportResult::Success { config, .. } => config,
            ImportResult::Failure { errors } => panic!("{errors:?}"),
        };
        let plan = EnginePlan::from_config(&config);
        let entry = plan.entry(Some("game.exe"));
        assert_eq!(entry.applied.kind, snapkey_core::AppliedKind::Profile);
        assert!(entry.applied.groups_live);
        // Unknown applications fall back to the default entry.
        assert_eq!(plan.entry(Some("other.exe")), &plan.default);
    }

    #[test]
    fn stopped_status_has_the_default_applied_rule() {
        let status = to_status(Phase::Stopped, EngineSnapshot::default());
        assert_eq!(status.foreground_exe, None);
        assert_eq!(status.applied_rule, AppliedPlan::default());
    }
}
