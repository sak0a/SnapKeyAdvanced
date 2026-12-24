//! Guesses the keyboard layout, which decides how a v3 file's virtual keys are read.

use snapkey_core::Layout;

/// Looks at where the active Windows layout puts Y and Q, which works for any language.
#[cfg(windows)]
pub fn detect() -> Layout {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetKeyboardLayout, MapVirtualKeyExW, MAPVK_VK_TO_VSC,
    };
    // SAFETY: neither call has preconditions.
    let scancode =
        |vk: u8| unsafe { MapVirtualKeyExW(u32::from(vk), MAPVK_VK_TO_VSC, GetKeyboardLayout(0)) };
    from_scancodes(scancode(b'Q'), scancode(b'Y'))
}

#[cfg(not(windows))]
pub fn detect() -> Layout {
    Layout::Qwerty
}

#[cfg_attr(not(windows), allow(dead_code))]
fn from_scancodes(q: u32, y: u32) -> Layout {
    match (q, y) {
        (0x1E, _) => Layout::Azerty,
        (_, 0x2C) => Layout::Qwertz,
        _ => Layout::Qwerty,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layouts_are_told_apart_by_q_and_y() {
        assert_eq!(from_scancodes(0x10, 0x15), Layout::Qwerty);
        assert_eq!(from_scancodes(0x10, 0x2C), Layout::Qwertz);
        assert_eq!(from_scancodes(0x1E, 0x15), Layout::Azerty);
        assert_eq!(from_scancodes(0, 0), Layout::Qwerty);
    }
}
