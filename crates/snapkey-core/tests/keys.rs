use snapkey_core::keys::*;
use snapkey_core::Layout;
use std::collections::HashSet;

const LAYOUTS: [Layout; 3] = [Layout::Qwerty, Layout::Qwertz, Layout::Azerty];

#[test]
fn table_is_complete_and_unambiguous() {
    assert_eq!(KEYS.len(), 105);
    let codes: HashSet<_> = KEYS.iter().map(|k| k.code).collect();
    let scancodes: HashSet<_> = KEYS.iter().map(|k| k.scancode).collect();
    let vks: HashSet<_> = KEYS.iter().map(|k| k.vk).collect();
    assert_eq!(codes.len(), KEYS.len());
    assert_eq!(scancodes.len(), KEYS.len());
    assert_eq!(
        vks.len(),
        KEYS.len() - 1,
        "only Enter/NumpadEnter share a vk"
    );
}

#[test]
fn lookups_round_trip() {
    for key in KEYS {
        assert_eq!(key_by_code(key.code), Some(key));
        assert_eq!(key_by_scancode(key.scancode), Some(key));
        if key.code == "NumpadEnter" {
            assert_eq!(key_by_vk(key.vk).unwrap().code, "Enter");
        } else {
            assert_eq!(key_by_vk(key.vk), Some(key));
        }
    }
    assert_eq!(key_by_code("keya"), None);
    assert_eq!(key_by_code(""), None);
    assert_eq!(key_by_scancode(0), None);
    assert_eq!(key_by_vk(0), None);
}

#[test]
fn extended_keys_have_their_prefix() {
    let scancode = |code| key_by_code(code).unwrap().scancode;
    assert_eq!(scancode("KeyA"), 0x1E);
    assert_eq!(scancode("ArrowLeft"), 0xE04B);
    assert_eq!(scancode("Numpad4"), 0x4B);
    assert_eq!(scancode("ControlRight"), 0xE01D);
    assert_eq!(scancode("NumpadDivide"), 0xE035);
    assert_eq!(scancode("NumLock"), 0x45);
    assert_eq!(scancode("Pause"), 0xE11D);
}

#[test]
fn hook_scancodes_resolve_including_windows_quirks() {
    let hook = |sc, ext| key_by_hook_scancode(sc, ext).map(|k| k.code);
    for key in KEYS {
        if matches!(key.code, "Pause" | "NumLock" | "ShiftRight") {
            continue;
        }
        let extended = key.scancode & 0xFF00 == 0xE000;
        assert_eq!(
            hook(u32::from(key.scancode & 0xFF), extended),
            Some(key.code)
        );
    }
    assert_eq!(hook(0x36, true), Some("ShiftRight"));
    assert_eq!(hook(0x36, false), Some("ShiftRight"));
    assert_eq!(hook(0x45, true), Some("NumLock"));
    assert_eq!(hook(0x45, false), Some("Pause"));
    assert_eq!(hook(0x46, true), Some("Pause"));
    assert_eq!(hook(0x54, false), Some("PrintScreen"));
    assert_eq!(hook(0x21D, false), None);
    assert_eq!(hook(0, false), None);
    assert_eq!(hook(u32::MAX, true), None);
}

#[test]
fn legacy_letters_follow_the_layout() {
    let map = |vk: u8, layout| key_by_legacy_vk(vk.into(), layout).unwrap().code;
    for letter in b'A'..=b'Z' {
        assert_eq!(
            map(letter, Layout::Qwerty),
            format!("Key{}", char::from(letter))
        );
    }
    assert_eq!(map(b'Z', Layout::Qwertz), "KeyY");
    assert_eq!(map(b'Y', Layout::Qwertz), "KeyZ");
    assert_eq!(map(b'Q', Layout::Azerty), "KeyA");
    assert_eq!(map(b'A', Layout::Azerty), "KeyQ");
    assert_eq!(map(b'Z', Layout::Azerty), "KeyW");
    assert_eq!(map(b'W', Layout::Azerty), "KeyZ");
    assert_eq!(map(b'M', Layout::Azerty), "Semicolon");
    assert_eq!(map(b'D', Layout::Azerty), "KeyD");
}

#[test]
fn legacy_vk_mapping_is_injective_per_layout() {
    for layout in LAYOUTS {
        let mut seen = HashSet::new();
        for vk in (0..=0xFFFF).filter(|vk| !matches!(vk, 0x0C | 0x10..=0x12)) {
            if let Some(key) = key_by_legacy_vk(vk, layout) {
                assert!(seen.insert(key.code), "{layout:?} {vk:#x} -> {}", key.code);
            }
        }
        // Every key except NumpadEnter (shares its vk with Enter) is reachable.
        assert_eq!(seen.len(), KEYS.len() - 1, "{layout:?}");
    }
}

#[test]
fn legacy_layout_independent_keys() {
    for layout in LAYOUTS {
        let map = |vk| key_by_legacy_vk(vk, layout).map(|k| k.code);
        assert_eq!(map(0x25), Some("ArrowLeft"));
        assert_eq!(map(0x64), Some("Numpad4"));
        assert_eq!(map(0xA3), Some("ControlRight"));
        assert_eq!(map(0x10), Some("ShiftLeft"));
        assert_eq!(map(0x31), Some("Digit1"));
        assert_eq!(map(0xE2), Some("IntlBackslash"));
        assert_eq!(map(0xFF), None);
        assert_eq!(map(0x100), None);
    }
}
