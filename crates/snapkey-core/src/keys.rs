//! The supported key table and lookups between its three identities.

use crate::config::Layout;

/// One physical key of a full-size 104/105-key board.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeyInfo {
    /// W3C `KeyboardEvent.code`.
    pub code: &'static str,
    /// Set-1 make code; extended keys are `0xE0xx`.
    ///
    /// `Pause` is the one key with an `E1` prefix and is stored as `0xE11D`, the value
    /// `MapVirtualKeyEx(.., MAPVK_VK_TO_VSC_EX)` reports for it.
    pub scancode: u16,
    /// Windows virtual-key code on a US layout. `Enter` and `NumpadEnter` share `0x0D`.
    pub vk: u16,
}

macro_rules! key_table {
    ($($code:literal $scancode:literal $vk:literal,)*) => {
        &[$(KeyInfo { code: $code, scancode: $scancode, vk: $vk },)*]
    };
}

/// Every supported key.
pub const KEYS: &[KeyInfo] = key_table![
    "Escape" 0x0001 0x1B,
    "F1" 0x003B 0x70,
    "F2" 0x003C 0x71,
    "F3" 0x003D 0x72,
    "F4" 0x003E 0x73,
    "F5" 0x003F 0x74,
    "F6" 0x0040 0x75,
    "F7" 0x0041 0x76,
    "F8" 0x0042 0x77,
    "F9" 0x0043 0x78,
    "F10" 0x0044 0x79,
    "F11" 0x0057 0x7A,
    "F12" 0x0058 0x7B,
    "PrintScreen" 0xE037 0x2C,
    "ScrollLock" 0x0046 0x91,
    "Pause" 0xE11D 0x13,
    "Backquote" 0x0029 0xC0,
    "Digit1" 0x0002 0x31,
    "Digit2" 0x0003 0x32,
    "Digit3" 0x0004 0x33,
    "Digit4" 0x0005 0x34,
    "Digit5" 0x0006 0x35,
    "Digit6" 0x0007 0x36,
    "Digit7" 0x0008 0x37,
    "Digit8" 0x0009 0x38,
    "Digit9" 0x000A 0x39,
    "Digit0" 0x000B 0x30,
    "Minus" 0x000C 0xBD,
    "Equal" 0x000D 0xBB,
    "Backspace" 0x000E 0x08,
    "Tab" 0x000F 0x09,
    "KeyQ" 0x0010 0x51,
    "KeyW" 0x0011 0x57,
    "KeyE" 0x0012 0x45,
    "KeyR" 0x0013 0x52,
    "KeyT" 0x0014 0x54,
    "KeyY" 0x0015 0x59,
    "KeyU" 0x0016 0x55,
    "KeyI" 0x0017 0x49,
    "KeyO" 0x0018 0x4F,
    "KeyP" 0x0019 0x50,
    "BracketLeft" 0x001A 0xDB,
    "BracketRight" 0x001B 0xDD,
    "Backslash" 0x002B 0xDC,
    "CapsLock" 0x003A 0x14,
    "KeyA" 0x001E 0x41,
    "KeyS" 0x001F 0x53,
    "KeyD" 0x0020 0x44,
    "KeyF" 0x0021 0x46,
    "KeyG" 0x0022 0x47,
    "KeyH" 0x0023 0x48,
    "KeyJ" 0x0024 0x4A,
    "KeyK" 0x0025 0x4B,
    "KeyL" 0x0026 0x4C,
    "Semicolon" 0x0027 0xBA,
    "Quote" 0x0028 0xDE,
    "Enter" 0x001C 0x0D,
    "ShiftLeft" 0x002A 0xA0,
    "IntlBackslash" 0x0056 0xE2,
    "KeyZ" 0x002C 0x5A,
    "KeyX" 0x002D 0x58,
    "KeyC" 0x002E 0x43,
    "KeyV" 0x002F 0x56,
    "KeyB" 0x0030 0x42,
    "KeyN" 0x0031 0x4E,
    "KeyM" 0x0032 0x4D,
    "Comma" 0x0033 0xBC,
    "Period" 0x0034 0xBE,
    "Slash" 0x0035 0xBF,
    "ShiftRight" 0x0036 0xA1,
    "ControlLeft" 0x001D 0xA2,
    "MetaLeft" 0xE05B 0x5B,
    "AltLeft" 0x0038 0xA4,
    "Space" 0x0039 0x20,
    "AltRight" 0xE038 0xA5,
    "MetaRight" 0xE05C 0x5C,
    "ContextMenu" 0xE05D 0x5D,
    "ControlRight" 0xE01D 0xA3,
    "Insert" 0xE052 0x2D,
    "Home" 0xE047 0x24,
    "PageUp" 0xE049 0x21,
    "Delete" 0xE053 0x2E,
    "End" 0xE04F 0x23,
    "PageDown" 0xE051 0x22,
    "ArrowUp" 0xE048 0x26,
    "ArrowLeft" 0xE04B 0x25,
    "ArrowDown" 0xE050 0x28,
    "ArrowRight" 0xE04D 0x27,
    "NumLock" 0x0045 0x90,
    "NumpadDivide" 0xE035 0x6F,
    "NumpadMultiply" 0x0037 0x6A,
    "NumpadSubtract" 0x004A 0x6D,
    "NumpadAdd" 0x004E 0x6B,
    "NumpadEnter" 0xE01C 0x0D,
    "NumpadDecimal" 0x0053 0x6E,
    "Numpad0" 0x0052 0x60,
    "Numpad1" 0x004F 0x61,
    "Numpad2" 0x0050 0x62,
    "Numpad3" 0x0051 0x63,
    "Numpad4" 0x004B 0x64,
    "Numpad5" 0x004C 0x65,
    "Numpad6" 0x004D 0x66,
    "Numpad7" 0x0047 0x67,
    "Numpad8" 0x0048 0x68,
    "Numpad9" 0x0049 0x69,
];

/// Looks a key up by its W3C code (case-sensitive).
pub fn key_by_code(code: &str) -> Option<&'static KeyInfo> {
    KEYS.iter().find(|k| k.code == code)
}

/// Looks a key up by its set-1 scancode as stored in [`KeyInfo::scancode`].
pub fn key_by_scancode(scancode: u16) -> Option<&'static KeyInfo> {
    KEYS.iter().find(|k| k.scancode == scancode)
}

/// Looks a key up by its US-layout virtual key. `0x0D` yields `Enter`, not `NumpadEnter`.
pub fn key_by_vk(vk: u16) -> Option<&'static KeyInfo> {
    KEYS.iter().find(|k| k.vk == vk)
}

/// Resolves the `scanCode` / `LLKHF_EXTENDED` pair of a low-level keyboard hook event.
///
/// Windows does not report plain set-1 codes for a few keys, so a hook must not simply OR
/// in `0xE000`: right Shift and NumLock carry the extended flag although their make codes
/// have no prefix, Pause arrives as a non-extended `0x45`, and Alt+PrintScreen and
/// Ctrl+Pause use separate codes. The synthetic left Ctrl of AltGr (`0x21D`) is `None`.
pub fn key_by_hook_scancode(scan_code: u32, extended: bool) -> Option<&'static KeyInfo> {
    let scancode = match (scan_code, extended) {
        (0x36, _) => 0x36,
        (0x45, true) => 0x45,
        (0x45, false) | (0x46, true) => 0xE11D,
        (0x54, false) => 0xE037,
        (1..=0xFF, true) => 0xE000 | scan_code as u16,
        (1..=0xFF, false) => scan_code as u16,
        _ => return None,
    };
    key_by_scancode(scancode)
}

/// Maps a virtual key stored in a v3 config to the physical key that produces it on `layout`.
///
/// Letters and OEM punctuation depend on the layout; everything else does not. The generic
/// Shift/Ctrl/Alt codes resolve to the left-hand key.
pub fn key_by_legacy_vk(vk: u16, layout: Layout) -> Option<&'static KeyInfo> {
    let generic = match vk {
        0x0C => Some("Numpad5"), // VK_CLEAR: Numpad5 with NumLock off
        0x10 => Some("ShiftLeft"),
        0x11 => Some("ControlLeft"),
        0x12 => Some("AltLeft"),
        _ => None,
    };
    if let Some(code) = generic {
        return key_by_code(code);
    }
    // Differences from the US layout, as defined by KBDGR.DLL and KBDFR.DLL.
    let code = match (layout, vk) {
        (Layout::Qwertz, 0x59) => "KeyZ",
        (Layout::Qwertz, 0x5A) => "KeyY",
        (Layout::Qwertz, 0xBA) => "BracketLeft",
        (Layout::Qwertz, 0xBB) => "BracketRight",
        (Layout::Qwertz, 0xBD) => "Slash",
        (Layout::Qwertz, 0xBF) => "Backslash",
        (Layout::Qwertz, 0xC0) => "Semicolon",
        (Layout::Qwertz, 0xDB) => "Minus",
        (Layout::Qwertz, 0xDC) => "Backquote",
        (Layout::Qwertz, 0xDD) => "Equal",

        (Layout::Azerty, 0x41) => "KeyQ",
        (Layout::Azerty, 0x51) => "KeyA",
        (Layout::Azerty, 0x57) => "KeyZ",
        (Layout::Azerty, 0x5A) => "KeyW",
        (Layout::Azerty, 0x4D) => "Semicolon",
        (Layout::Azerty, 0xBA) => "BracketRight",
        (Layout::Azerty, 0xBC) => "KeyM",
        (Layout::Azerty, 0xBD) => return None, // no key produces VK_OEM_MINUS
        (Layout::Azerty, 0xBE) => "Comma",
        (Layout::Azerty, 0xBF) => "Period",
        (Layout::Azerty, 0xC0) => "Quote",
        (Layout::Azerty, 0xDB) => "Minus",
        (Layout::Azerty, 0xDD) => "BracketLeft",
        (Layout::Azerty, 0xDE) => "Backquote",
        (Layout::Azerty, 0xDF) => "Slash",
        _ => return key_by_vk(vk),
    };
    key_by_code(code)
}
