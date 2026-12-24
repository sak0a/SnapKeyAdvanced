//! Windows implementation, built only on documented Win32 facilities.

mod foreground;
mod hook;
mod layout;
mod registry;

pub(crate) use hook::Session;
pub(crate) use layout::detect_keyboard_layout;
pub(crate) use registry::{clear_system_remap, is_elevated, read_system_remap, write_system_remap};

#[cfg(feature = "native-tests")]
pub use hook::SYNTHETIC_SOURCE_MARKER;

use crate::{Capabilities, PlatformError};

pub(crate) const CAPABILITIES: Capabilities = Capabilities {
    session_remap: true,
    system_remap: true,
};

/// The calling thread's last Win32 error, attributed to `operation`.
fn last_error(operation: &'static str) -> PlatformError {
    // SAFETY: no preconditions.
    let code = unsafe { windows_sys::Win32::Foundation::GetLastError() };
    PlatformError::Os { operation, code }
}
