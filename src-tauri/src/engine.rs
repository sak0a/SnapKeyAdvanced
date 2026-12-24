//! The session engine as the app sees it: consent, IPC status and config changes.

use serde::Serialize;
use snapkey_core::{effective_remaps, Config};
use snapkey_platform::{EngineOptions, EngineSnapshot, RemapEngine};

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
        (self.state, self.active_bindings, &self.last_error)
            != (other.state, other.active_bindings, &other.last_error)
    }
}

/// What the app last asked for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Phase {
    Stopped,
    Started,
    Failed,
}

/// What the engine was last given.
#[derive(Debug, Clone, Default, PartialEq)]
struct Setup {
    pairs: Vec<(u16, u16)>,
    options: EngineOptions,
}

impl Setup {
    fn of(config: &Config) -> Self {
        Self {
            pairs: config
                .active_profile()
                .map(effective_remaps)
                .unwrap_or_default(),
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
            applied: Setup::default(),
            consent: false,
        }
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
            if self.inner.update(&setup.pairs).is_ok() {
                self.applied = setup;
            }
        } else {
            self.inner.stop();
            let _ = self.run(setup);
        }
    }

    fn run(&mut self, setup: Setup) -> Result<()> {
        let result = self.inner.start(&setup.pairs, setup.options);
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
                "stats": {
                    "eventsSeen": 0,
                    "eventsRemapped": 0,
                    "avgHookMicros": null,
                    "maxHookMicros": null
                }
            })
        );
    }
}
