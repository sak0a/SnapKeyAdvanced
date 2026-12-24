//! Stub for operating systems without an implementation.

use std::convert::Infallible;
use std::sync::Arc;

use crate::engine::Listener;
use crate::remap::Tables;
use crate::{Capabilities, DetectedKeyboardLayout, EngineOptions, EngineSnapshot, PlatformError};

pub(crate) const CAPABILITIES: Capabilities = Capabilities {
    session_remap: false,
    system_remap: false,
};

/// Cannot be constructed.
pub(crate) struct Session(Infallible);

impl Session {
    pub(crate) fn start(
        _: Tables,
        _: EngineOptions,
        _: Arc<Listener>,
    ) -> Result<Self, PlatformError> {
        Err(PlatformError::Unsupported)
    }

    pub(crate) fn update(&self, _: Tables) -> Result<(), PlatformError> {
        match self.0 {}
    }

    pub(crate) fn stop(self) -> EngineSnapshot {
        match self.0 {}
    }

    pub(crate) fn is_running(&self) -> bool {
        match self.0 {}
    }

    pub(crate) fn snapshot(&self) -> EngineSnapshot {
        match self.0 {}
    }
}

pub(crate) fn read_system_remap() -> Result<Vec<(u16, u16)>, PlatformError> {
    Err(PlatformError::Unsupported)
}

pub(crate) fn write_system_remap(_: &[(u16, u16)]) -> Result<(), PlatformError> {
    Err(PlatformError::Unsupported)
}

pub(crate) fn clear_system_remap() -> Result<(), PlatformError> {
    Err(PlatformError::Unsupported)
}

pub(crate) fn is_elevated() -> bool {
    false
}

pub(crate) fn detect_keyboard_layout() -> Option<DetectedKeyboardLayout> {
    None
}
