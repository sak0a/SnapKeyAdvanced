use std::sync::{mpsc, Arc, Mutex, PoisonError};

use snapkey_core::{AppliedPlan, EnginePlan};

use crate::imp;
use crate::remap::Tables;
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
    /// Number of one-to-one mappings in effect for the foreground application; 0 when stopped
    /// or blocked.
    pub active_bindings: usize,
    /// Physical key events (presses, repeats and releases) seen since the last start.
    /// Not counted while the foreground application is blocked.
    pub events_seen: u64,
    /// Those of them that were not passed through unchanged: remapped, or resolved by a group.
    pub events_remapped: u64,
    /// Mean time the engine spent per event, including `SendInput` and hooks of other programs
    /// that run inside it. `None` without [`EngineOptions::diagnostics`] or without events.
    pub avg_hook_micros: Option<f64>,
    /// Longest time spent on one event, under the same conditions.
    pub max_hook_micros: Option<f64>,
    /// Last failure, for display. Cleared by a successful start or update.
    pub last_error: Option<String>,
    /// Lowercase file name of the foreground application's executable. `None` when stopped or
    /// when Windows does not reveal it.
    pub foreground_exe: Option<String>,
    /// Which plan entry applies to that application and why. `None` when stopped.
    pub applied: Option<AppliedPlan>,
}

/// Reports that another application came to the foreground while the engine runs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForegroundChange {
    /// As [`EngineSnapshot::foreground_exe`].
    pub exe: Option<String>,
    /// As [`EngineSnapshot::applied`].
    pub applied: AppliedPlan,
}

/// Where foreground changes are reported. Outlives sessions, so subscribing once is enough.
#[derive(Default)]
pub(crate) struct Listener(Mutex<Option<mpsc::Sender<ForegroundChange>>>);

#[cfg_attr(not(windows), allow(dead_code))]
impl Listener {
    pub(crate) fn notify(&self, change: ForegroundChange) {
        let mut sender = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if sender.as_ref().is_some_and(|s| s.send(change).is_err()) {
            *sender = None; // the receiver is gone
        }
    }

    fn subscribe(&self) -> mpsc::Receiver<ForegroundChange> {
        let (sender, receiver) = mpsc::channel();
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(sender);
        receiver
    }
}

/// Applies an [`EnginePlan`] to live input for as long as it runs. Stopped initially and when
/// dropped.
///
/// The plan entry of the application in the foreground applies. Without key groups, each
/// physical key event yields at most one event: itself, or the same press, repeat or release of
/// the mapped key. Mappings do not chain, so A to B plus B to A is a swap. With key groups, an
/// event yields at most the release of the losing key and the press of the winning one, at
/// once. Events that need no change are passed through, not re-injected. Input injected by
/// other software is left alone.
///
/// Mapped keys and group members that are held during [`update_plan`](Self::update_plan),
/// [`stop`](Self::stop) or a switch to an application with another plan entry are released
/// first. Other keys already held at that moment act as themselves until they are released.
///
/// On Windows, input into windows of elevated programs is not visible to a non-elevated
/// engine and is not remapped. Only one engine can run per process. The type is `Send + Sync`;
/// all methods may block briefly on the engine thread.
#[derive(Default)]
pub struct RemapEngine {
    session: Option<imp::Session>,
    /// The final snapshot while stopped. While running, only the error is used.
    last: EngineSnapshot,
    listener: Arc<Listener>,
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

    /// Starts applying `plan`, usually [`EnginePlan::from_config`].
    ///
    /// Returns once the engine is active. Fails with [`PlatformError::AlreadyRunning`] when an
    /// engine runs in this process, and with [`PlatformError::InvalidMapping`] or
    /// [`PlatformError::InvalidGroup`] for an unusable plan.
    pub fn start_plan(
        &mut self,
        plan: &EnginePlan,
        options: EngineOptions,
    ) -> Result<(), PlatformError> {
        self.reap();
        if self.session.is_some() {
            return Err(PlatformError::AlreadyRunning);
        }
        let session = Tables::build(plan)
            .and_then(|tables| imp::Session::start(tables, options, Arc::clone(&self.listener)));
        match session {
            Ok(session) => {
                self.session = Some(session);
                self.last = EngineSnapshot::default();
                Ok(())
            }
            Err(e) => Err(self.record(e)),
        }
    }

    /// Replaces the plan atomically while running. On error the old one stays active.
    pub fn update_plan(&mut self, plan: &EnginePlan) -> Result<(), PlatformError> {
        self.reap();
        let Some(session) = &self.session else {
            return Err(PlatformError::NotRunning);
        };
        match Tables::build(plan).and_then(|tables| session.update(tables)) {
            Ok(()) => {
                self.last.last_error = None;
                Ok(())
            }
            Err(e) => Err(self.record(e)),
        }
    }

    /// [`start_plan`](Self::start_plan) with [`EnginePlan::from_remaps`]: `(from, to)` scancode
    /// pairs for every application.
    pub fn start(
        &mut self,
        pairs: &[(u16, u16)],
        options: EngineOptions,
    ) -> Result<(), PlatformError> {
        self.start_plan(&EnginePlan::from_remaps(pairs), options)
    }

    /// [`update_plan`](Self::update_plan) with [`EnginePlan::from_remaps`].
    pub fn update(&mut self, pairs: &[(u16, u16)]) -> Result<(), PlatformError> {
        self.update_plan(&EnginePlan::from_remaps(pairs))
    }

    /// Reports every later change of the foreground application while the engine runs, across
    /// restarts. Starting and updating report nothing; read [`status`](Self::status) then.
    ///
    /// Receive on a thread of your own. It may call into the engine. A new call replaces the
    /// previous receiver, whose iteration ends, as it does when the engine is dropped.
    pub fn foreground_changes(&self) -> mpsc::Receiver<ForegroundChange> {
        self.listener.subscribe()
    }

    /// Pretends that `exe` is in the foreground and ignores the real foreground application
    /// until the engine stops or [`clear_test_foreground`](Self::clear_test_foreground) is
    /// called. Exists only with the `native-tests` feature.
    #[cfg(all(windows, feature = "native-tests"))]
    pub fn set_test_foreground(&self, exe: Option<&str>) -> Result<(), PlatformError> {
        let session = self.session.as_ref().ok_or(PlatformError::NotRunning)?;
        session.set_test_foreground(exe.map(str::to_lowercase))
    }

    /// Lets the next real foreground change take effect again. Exists only with the
    /// `native-tests` feature.
    #[cfg(all(windows, feature = "native-tests"))]
    pub fn clear_test_foreground(&self) -> Result<(), PlatformError> {
        let session = self.session.as_ref().ok_or(PlatformError::NotRunning)?;
        session.clear_test_foreground()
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

    #[test]
    fn subscribing_replaces_the_receiver_and_survives_its_loss() {
        let engine = RemapEngine::new();
        let change = ForegroundChange {
            exe: Some("a.exe".into()),
            applied: AppliedPlan::default(),
        };
        engine.listener.notify(change.clone());
        let first = engine.foreground_changes();
        let second = engine.foreground_changes();
        engine.listener.notify(change.clone());
        assert!(first.recv().is_err());
        assert_eq!(second.recv(), Ok(change.clone()));
        drop(second);
        engine.listener.notify(change);
        let last = engine.foreground_changes();
        drop(engine);
        assert!(last.recv().is_err());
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
