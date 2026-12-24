//! Stub for operating systems without an implementation.

use std::convert::Infallible;

use crate::remap::Table;
use crate::{Capabilities, DetectedKeyboardLayout, EngineOptions, EngineSnapshot, PlatformError};

pub(crate) const CAPABILITIES: Capabilities = Capabilities {
    session_remap: false,
    system_remap: false,
};

/// Cannot be constructed.
pub(crate) struct Session(Infallible);

impl Session {
    pub(crate) fn start(_: Table, _: EngineOptions) -> Result<Self, PlatformError> {
        Err(PlatformError::Unsupported)
    }

    pub(crate) fn update(&self, _: Table) -> Result<(), PlatformError> {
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
