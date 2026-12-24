//! Reads the active keyboard layout. Nothing here changes keyboard or layout state.

use std::mem::size_of_val;
use std::ptr::null_mut;

use windows_sys::core::{w, PCWSTR};
use windows_sys::Win32::Foundation::ERROR_SUCCESS;
use windows_sys::Win32::Globalization::LCIDToLocaleName;
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_LOCAL_MACHINE,
    KEY_ENUMERATE_SUB_KEYS, KEY_QUERY_VALUE, RRF_RT_REG_SZ,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetKeyboardLayout, GetKeyboardLayoutNameW, MapVirtualKeyExW, ToUnicodeEx, HKL,
    MAPVK_VSC_TO_VK_EX, VK_SPACE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

use crate::DetectedKeyboardLayout;

/// `ToUnicodeEx`: do not change the keyboard state. Honored since Windows 10 1607.
const KEEP_KEYBOARD_STATE: u32 = 0x4;

/// Keys that may type a character: digit row, three letter rows, and the extra ISO key.
fn typing_scancodes() -> impl Iterator<Item = u16> {
    (0x02..=0x0D)
        .chain(0x10..=0x1B)
        .chain(0x1E..=0x29)
        .chain(0x2B..=0x35)
        .chain([0x56])
}

pub(crate) fn detect_keyboard_layout() -> Option<DetectedKeyboardLayout> {
    // SAFETY: none of these calls has preconditions; a null window or process is permitted.
    // Without a foreground window the thread is 0, which means the calling thread.
    let (own, foreground) = unsafe {
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), null_mut());
        (GetKeyboardLayout(0), GetKeyboardLayout(thread))
    };
    let hkl = if foreground.is_null() {
        own
    } else {
        foreground
    };
    if hkl.is_null() {
        return None;
    }

    let layouts = LayoutsKey::open();
    let own_klid = if hkl == own { own_klid() } else { None };
    let klid = own_klid.unwrap_or_else(|| {
        klid_from_hkl(hkl as usize as u32, |id| {
            layouts.as_ref()?.klid_with_layout_id(id)
        })
    });
    let name = layouts
        .as_ref()
        .and_then(|layouts| layouts.string(&klid, w!("Layout Text")))
        .filter(|name| !name.trim().is_empty())
        .or_else(|| locale_name(hkl as usize as u32 & 0xFFFF))
        .unwrap_or_else(|| klid.clone());

    let legends = typing_scancodes()
        .filter_map(|scancode| Some((scancode, legend(scancode, hkl)?)))
        .collect();
    Some(DetectedKeyboardLayout {
        klid,
        name,
        legends,
    })
}

/// The layout identifier of the calling thread, the only one Windows reports directly.
fn own_klid() -> Option<String> {
    let mut name = [0u16; 9];
    // SAFETY: the buffer has KL_NAMELENGTH characters.
    let ok = unsafe { GetKeyboardLayoutNameW(name.as_mut_ptr()) };
    (ok != 0).then(|| from_wide(&name))
}

/// Derives the layout identifier from a layout handle. The low word of a handle is the input
/// language. The high word is the low word of the identifier, or `0xF000 | layout id` for
/// variants, or `0xE...` for an IME, whose handle and identifier are equal.
fn klid_from_hkl(hkl: u32, klid_with_layout_id: impl Fn(u16) -> Option<String>) -> String {
    let device = (hkl >> 16) as u16;
    match device >> 12 {
        0xF => {
            klid_with_layout_id(device & 0x0FFF).unwrap_or_else(|| format!("{:08X}", hkl & 0xFFFF))
        }
        0xE => format!("{hkl:08X}"),
        _ if device == 0 => format!("{:08X}", hkl & 0xFFFF),
        _ => format!("{device:08X}"),
    }
}

/// `HKLM\SYSTEM\CurrentControlSet\Control\Keyboard Layouts`, opened for reading.
struct LayoutsKey(HKEY);

impl LayoutsKey {
    fn open() -> Option<Self> {
        let mut key: HKEY = null_mut();
        // SAFETY: the path is NUL-terminated and `key` is a valid out pointer.
        let code = unsafe {
            RegOpenKeyExW(
                HKEY_LOCAL_MACHINE,
                w!("SYSTEM\\CurrentControlSet\\Control\\Keyboard Layouts"),
                0,
                KEY_ENUMERATE_SUB_KEYS | KEY_QUERY_VALUE,
                &mut key,
            )
        };
        (code == ERROR_SUCCESS).then_some(Self(key))
    }

    /// A string value of the layout `klid`. `value` must be a literal made by `w!`.
    fn string(&self, klid: &str, value: PCWSTR) -> Option<String> {
        let klid: Vec<u16> = klid.encode_utf16().chain([0]).collect();
        let mut text = [0u16; 256];
        let mut bytes = size_of_val(&text) as u32;
        // SAFETY: the key is open, both strings are NUL-terminated, and `text` is writable for
        // `bytes` bytes.
        let code = unsafe {
            RegGetValueW(
                self.0,
                klid.as_ptr(),
                value,
                RRF_RT_REG_SZ,
                null_mut(),
                text.as_mut_ptr().cast(),
                &mut bytes,
            )
        };
        (code == ERROR_SUCCESS).then(|| from_wide(&text))
    }

    fn klid_with_layout_id(&self, id: u16) -> Option<String> {
        (0..).map_while(|index| self.klid(index)).find(|klid| {
            self.string(klid, w!("Layout Id"))
                .and_then(|text| u16::from_str_radix(text.trim(), 16).ok())
                == Some(id)
        })
    }

    fn klid(&self, index: u32) -> Option<String> {
        // Registry key names have at most 255 characters.
        let mut name = [0u16; 256];
        let mut len = name.len() as u32;
        // SAFETY: the key is open, `name` is writable for `len` characters, and the other
        // pointers are optional.
        let code = unsafe {
            RegEnumKeyExW(
                self.0,
                index,
                name.as_mut_ptr(),
                &mut len,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
            )
        };
        (code == ERROR_SUCCESS).then(|| from_wide(&name))
    }
}

impl Drop for LayoutsKey {
    fn drop(&mut self) {
        // SAFETY: the key was opened by `open` and is closed only here.
        unsafe { RegCloseKey(self.0) };
    }
}

/// The name of a locale, such as `de-DE`.
fn locale_name(lcid: u32) -> Option<String> {
    // LOCALE_NAME_MAX_LENGTH
    let mut name = [0u16; 85];
    // SAFETY: `name` is writable for the length passed.
    let len = unsafe { LCIDToLocaleName(lcid, name.as_mut_ptr(), name.len() as i32, 0) };
    (len > 1).then(|| from_wide(&name))
}

/// Text up to the first NUL.
fn from_wide(text: &[u16]) -> String {
    let len = text.iter().position(|&c| c == 0).unwrap_or(text.len());
    String::from_utf16_lossy(&text[..len])
}

/// What the key types without modifiers, prepared for display.
fn legend(scancode: u16, hkl: HKL) -> Option<String> {
    // SAFETY: no preconditions.
    let vk = unsafe { MapVirtualKeyExW(scancode.into(), MAPVK_VSC_TO_VK_EX, hkl) };
    if vk == 0 {
        return None;
    }
    let mut text = [0u16; 8];
    let len = to_unicode(vk, scancode, &mut text, hkl);
    if len < 0 {
        // Windows versions that ignore KEEP_KEYBOARD_STATE now hold the dead key for this
        // thread. Space completes it; otherwise this has no effect.
        let mut ignored = [0u16; 8];
        for _ in 0..4 {
            if to_unicode(VK_SPACE.into(), 0x39, &mut ignored, hkl) >= 0 {
                break;
            }
        }
    }
    // A dead key returns a negative number and its spacing character.
    let len = if len < 0 { 1 } else { len as usize };
    let text = String::from_utf16(&text[..len.min(text.len())]).ok()?;
    display_legend(&text, hkl as usize as u16)
}

/// `ToUnicodeEx` with no key held and no lock active.
fn to_unicode(vk: u32, scancode: u16, text: &mut [u16; 8], hkl: HKL) -> i32 {
    let no_keys = [0u8; 256];
    // SAFETY: `no_keys` has the required 256 bytes and `text` is writable for the length passed.
    unsafe {
        ToUnicodeEx(
            vk,
            scancode.into(),
            no_keys.as_ptr(),
            text.as_mut_ptr(),
            text.len() as i32,
            KEEP_KEYBOARD_STATE,
            hkl,
        )
    }
}

/// Uppercases a single letter as printed on key caps; `None` if nothing would be visible.
fn display_legend(text: &str, language: u16) -> Option<String> {
    if text.chars().all(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let mut chars = text.chars();
    let (Some(letter), None) = (chars.next(), chars.next()) else {
        return Some(text.into());
    };
    // Turkish and Azerbaijani have a dotted and a dotless I.
    let dotted_i = matches!(language & 0x3FF, 0x1F | 0x2C);
    let upper = match letter {
        'i' if dotted_i => 'İ',
        'ı' if dotted_i => 'I',
        // Georgian capitals exist in Unicode but not on key caps or in most fonts.
        'ა'..='ჿ' => letter,
        _ => {
            let mut upper = letter.to_uppercase();
            match (upper.next(), upper.next()) {
                // Keeps ß, and Greek final sigma apart from sigma.
                (Some(upper), None) if upper.to_lowercase().eq([letter]) => upper,
                _ => letter,
            }
        }
    };
    Some(upper.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legends_are_shown_like_key_caps() {
        let german = |text| display_legend(text, 0x0407);
        for (typed, shown) in [
            ("a", "A"),
            ("ö", "Ö"),
            ("ß", "ß"),
            ("1", "1"),
            ("^", "^"),
            ("й", "Й"),
            ("ς", "ς"),
            ("σ", "Σ"),
            ("ა", "ა"),
            ("i", "I"),
            ("لا", "لا"),
        ] {
            assert_eq!(german(typed).as_deref(), Some(shown));
        }
        for invisible in ["", " ", "\u{a0}", "\u{1b}"] {
            assert_eq!(german(invisible), None);
        }
        assert_eq!(display_legend("i", 0x041F).as_deref(), Some("İ"));
        assert_eq!(display_legend("ı", 0x041F).as_deref(), Some("I"));
    }

    #[test]
    fn klid_is_derived_from_the_handle() {
        let lookup = |id| (id == 0x0002).then(|| "00010409".to_string());
        assert_eq!(klid_from_hkl(0x0407_0407, lookup), "00000407");
        // German input language with the US layout.
        assert_eq!(klid_from_hkl(0x0409_0407, lookup), "00000409");
        assert_eq!(klid_from_hkl(0xF002_0409, lookup), "00010409");
        assert_eq!(klid_from_hkl(0xF0FF_0409, lookup), "00000409");
        assert_eq!(klid_from_hkl(0xE001_0411, lookup), "E0010411");
    }

    #[test]
    fn layout_ids_are_found_in_the_registry() {
        let layouts = LayoutsKey::open().unwrap();
        // United States-Dvorak.
        assert_eq!(
            layouts.klid_with_layout_id(0x0002).as_deref(),
            Some("00010409")
        );
        assert_eq!(layouts.klid_with_layout_id(0x0FFF), None);
    }

    // Only reads, and works with whatever layout the machine has.
    #[test]
    fn detects_a_layout() {
        let layout = detect_keyboard_layout().unwrap();
        assert_eq!(layout.klid.len(), 8, "{layout:?}");
        assert!(!layout.name.is_empty());
        assert!(layout.legends.len() > 20, "{layout:?}");
        assert!(layout.legends.iter().all(|(_, legend)| !legend.is_empty()));
        // No dead key is left behind to change a second result.
        assert_eq!(detect_keyboard_layout(), Some(layout));
    }
}
