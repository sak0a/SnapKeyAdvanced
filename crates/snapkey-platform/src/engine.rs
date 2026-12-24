use crate::imp;
use crate::remap::Table;
use crate::PlatformError;

/// What the platform layer can do on this operating system.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Capabilities {
    /// [`RemapEngine`] works here.
    pub session_remap: bool,
    /// The persistent system-wide remap works here (it may still need elevation).
    pub system_remap: bool,
}

/// Options fixed when the engine starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct EngineOptions {
    /// Measure the time spent per key event. Off by default, as it adds two clock reads per event.
    pub diagnostics: bool,
}

/// State and statistics of the engine. Contains counters and timings only, never which keys
/// were pressed.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct EngineSnapshot {
    /// Whether the engine is remapping keys right now.
    pub running: bool,
    /// Number of active mappings; 0 when stopped.
    pub active_bindings: usize,
    /// Physical key events (presses, repeats and releases) seen since the last start.
    pub events_seen: u64,
    /// Those of them that were remapped.
    pub events_remapped: u64,
    /// Mean time the engine spent per event, including `SendInput` and hooks of other programs
    /// that run inside it. `None` without [`EngineOptions::diagnostics`] or without events.
    pub avg_hook_micros: Option<f64>,
    /// Longest time spent on one event, under the same conditions.
    pub max_hook_micros: Option<f64>,
    /// Last failure, for display. Cleared by a successful start or update.
    pub last_error: Option<String>,
}

/// One-to-one key remapping for as long as it runs. Stopped initially and when dropped.
///
/// Each physical key event yields exactly one event: itself, or the same press, repeat or
/// release of the mapped key. Mappings do not chain, so A to B plus B to A is a swap. Input
/// injected by other software is left alone.
///
/// Mapped keys that are held during [`update`](Self::update) or [`stop`](Self::stop) are
/// released first. Keys already held when their mapping appears act as themselves until they
/// are released.
///
/// On Windows, input into windows of elevated programs is not visible to a non-elevated
/// engine and is not remapped. Only one engine can run per process. The type is `Send + Sync`;
/// all methods may block briefly on the engine thread.
#[derive(Default)]
pub struct RemapEngine {
    session: Option<imp::Session>,
    /// The final snapshot while stopped. While running, only the bindings and error are used.
    last: EngineSnapshot,
}

impl RemapEngine {
    /// Creates a stopped engine. Touches nothing in the system.
    pub fn new() -> Self {
        Self::default()
    }

    /// What this operating system supports.
    pub fn capabilities() -> Capabilities {
        imp::CAPABILITIES
    }

    /// Starts remapping `(from, to)` scancode pairs.
    ///
    /// Returns once the engine is active. Fails with [`PlatformError::AlreadyRunning`] when an
    /// engine runs in this process and [`PlatformError::InvalidMapping`] for unusable pairs.
    pub fn start(
        &mut self,
        pairs: &[(u16, u16)],
        options: EngineOptions,
    ) -> Result<(), PlatformError> {
        self.reap();
        if self.session.is_some() {
            return Err(PlatformError::AlreadyRunning);
        }
        match Table::build(pairs).and_then(|table| imp::Session::start(table, options)) {
            Ok(session) => {
                self.session = Some(session);
                self.last = EngineSnapshot {
                    active_bindings: pairs.len(),
                    ..EngineSnapshot::default()
                };
                Ok(())
            }
            Err(e) => Err(self.record(e)),
        }
    }

    /// Replaces all mappings atomically while running. On error the old ones stay active.
    pub fn update(&mut self, pairs: &[(u16, u16)]) -> Result<(), PlatformError> {
        self.reap();
        let Some(session) = &self.session else {
            return Err(PlatformError::NotRunning);
        };
        match Table::build(pairs).and_then(|table| session.update(table)) {
            Ok(()) => {
                self.last.active_bindings = pairs.len();
                self.last.last_error = None;
                Ok(())
            }
            Err(e) => Err(self.record(e)),
        }
    }

    /// Releases held mapped keys and stops remapping. Returns when the hook is gone.
    /// Does nothing when stopped.
    pub fn stop(&mut self) {
        self.reap();
        if let Some(session) = self.session.take() {
            let mut snapshot = session.stop();
            snapshot.last_error = snapshot.last_error.or(self.last.last_error.take());
            self.last = snapshot;
        }
    }

    /// Current state. Statistics of the last run stay available after stopping.
    pub fn status(&self) -> EngineSnapshot {
        let Some(session) = &self.session else {
            return self.last.clone();
        };
        let mut snapshot = session.snapshot();
        if snapshot.running {
            snapshot.active_bindings = self.last.active_bindings;
        }
        snapshot.last_error = snapshot.last_error.or_else(|| self.last.last_error.clone());
        snapshot
    }

    /// Drops a session whose thread ended on its own.
    fn reap(&mut self) {
        if self.session.as_ref().is_some_and(|s| !s.is_running()) {
            self.last = self.status();
            self.session = None;
        }
    }

    fn record(&mut self, e: PlatformError) -> PlatformError {
        self.last.last_error = Some(e.to_string());
        e
    }
}

impl Drop for RemapEngine {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stopped_engine() {
        fn assert_send_sync<T: Send + Sync>() {}
        assert_send_sync::<RemapEngine>();

        let mut engine = RemapEngine::new();
        assert_eq!(engine.status(), EngineSnapshot::default());
        assert_eq!(engine.update(&[]), Err(PlatformError::NotRunning));
        engine.stop();
        assert_eq!(engine.status(), EngineSnapshot::default());
    }

    #[test]
    fn invalid_pairs_do_not_start_the_engine() {
        let mut engine = RemapEngine::new();
        let error = engine
            .start(&[(0x1E, 0x1E)], EngineOptions::default())
            .unwrap_err();
        assert_eq!(error.code(), "invalidMapping");
        assert!(!engine.status().running);
        assert_eq!(engine.status().last_error, Some(error.to_string()));
    }

    #[cfg(not(windows))]
    #[test]
    fn unsupported_platform() {
        assert!(!RemapEngine::capabilities().session_remap);
        assert_eq!(
            RemapEngine::new().start(&[], EngineOptions::default()),
            Err(PlatformError::Unsupported)
        );
        assert_eq!(crate::read_system_remap(), Err(PlatformError::Unsupported));
    }
}
