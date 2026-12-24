use std::fmt;

use crate::ScancodeMapError;

/// Errors of the platform layer. [`PlatformError::code`] gives a stable identifier for IPC.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum PlatformError {
    /// This operating system has no implementation.
    Unsupported,
    /// An engine is already running in this process.
    AlreadyRunning,
    /// The engine is not running.
    NotRunning,
    /// A mapping cannot be used.
    InvalidMapping {
        /// Source scancode.
        from: u16,
        /// Target scancode.
        to: u16,
        /// What is wrong with it.
        reason: &'static str,
    },
    /// A key group cannot be used.
    InvalidGroup {
        /// The offending member's scancode.
        key: u16,
        /// What is wrong with it.
        reason: &'static str,
    },
    /// Administrator rights are required.
    AccessDenied,
    /// The installed `Scancode Map` value is malformed.
    MalformedScancodeMap(ScancodeMapError),
    /// An operating system call failed.
    Os {
        /// Name of the failed call.
        operation: &'static str,
        /// Operating system error code.
        code: u32,
    },
}

impl PlatformError {
    /// Stable, machine-readable identifier.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Unsupported => "unsupported",
            Self::AlreadyRunning => "alreadyRunning",
            Self::NotRunning => "notRunning",
            Self::InvalidMapping { .. } => "invalidMapping",
            Self::InvalidGroup { .. } => "invalidGroup",
            Self::AccessDenied => "accessDenied",
            Self::MalformedScancodeMap(_) => "malformedScancodeMap",
            Self::Os { .. } => "osError",
        }
    }
}

impl fmt::Display for PlatformError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Unsupported => f.write_str("not supported on this operating system"),
            Self::AlreadyRunning => f.write_str("the remap engine is already running"),
            Self::NotRunning => f.write_str("the remap engine is not running"),
            Self::InvalidMapping { from, to, reason } => {
                write!(f, "invalid mapping {from:#06x} -> {to:#06x}: {reason}")
            }
            Self::InvalidGroup { key, reason } => {
                write!(f, "invalid key group member {key:#06x}: {reason}")
            }
            Self::AccessDenied => f.write_str("administrator rights are required"),
            Self::MalformedScancodeMap(e) => write!(f, "the Scancode Map value is malformed: {e}"),
            Self::Os { operation, code } => write!(f, "{operation} failed (error {code})"),
        }
    }
}

impl std::error::Error for PlatformError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::MalformedScancodeMap(e) => Some(e),
            _ => None,
        }
    }
}

impl From<ScancodeMapError> for PlatformError {
    fn from(e: ScancodeMapError) -> Self {
        Self::MalformedScancodeMap(e)
    }
}
