//! The active keyboard layout, for key legends and for reading a v3 file's virtual keys.

use std::collections::BTreeMap;

use serde::Serialize;
use snapkey_core::keys::key_by_scancode;
use snapkey_core::{classify_layout_family, Layout, LayoutSetting};
use snapkey_platform::DetectedKeyboardLayout;

#[derive(Debug, PartialEq, Serialize)]
pub struct DetectedLayout {
    id: String,
    name: String,
    family: Option<Layout>,
    /// By key code.
    legends: BTreeMap<&'static str, String>,
}

impl From<DetectedKeyboardLayout> for DetectedLayout {
    fn from(layout: DetectedKeyboardLayout) -> Self {
        let legends: BTreeMap<_, _> = layout
            .legends
            .into_iter()
            .filter_map(|(scancode, legend)| Some((key_by_scancode(scancode)?.code, legend)))
            .collect();
        Self {
            id: layout.klid,
            name: layout.name,
            family: classify_layout_family(|code| legends.get(code).map(String::as_str)),
            legends,
        }
    }
}

/// `None` where detection is not supported.
pub fn detect() -> Option<DetectedLayout> {
    snapkey_platform::detect_keyboard_layout().map(Into::into)
}

/// The concrete layout `setting` stands for right now.
pub fn resolve(setting: LayoutSetting) -> Layout {
    let family = match setting {
        LayoutSetting::Auto => detect().and_then(|layout| layout.family),
        _ => None,
    };
    setting.resolve(family)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn wire_shape() {
        let layout = |legends: &[(u16, &str)]| {
            DetectedLayout::from(DetectedKeyboardLayout {
                klid: "00000407".into(),
                name: "German".into(),
                legends: legends.iter().map(|&(sc, l)| (sc, l.into())).collect(),
            })
        };
        assert_eq!(
            serde_json::to_value(layout(&[(0x15, "Z"), (0x2C, "Y"), (0xFFFF, "?")])).unwrap(),
            json!({
                "id": "00000407", "name": "German", "family": "qwertz",
                "legends": { "KeyY": "Z", "KeyZ": "Y" }
            })
        );
        let unknown = serde_json::to_value(layout(&[(0x10, "Й")])).unwrap();
        assert_eq!(unknown["family"], json!(null));
    }

    #[test]
    fn a_manual_choice_overrides_detection() {
        assert_eq!(resolve(LayoutSetting::Azerty), Layout::Azerty);
        assert_eq!(resolve(LayoutSetting::Qwertz), Layout::Qwertz);
    }

    /// `cargo test -p snapkey-advanced layout -- --nocapture` shows this machine's layout.
    #[cfg(windows)]
    #[test]
    fn detects_the_layout_of_this_machine() {
        let layout = detect().unwrap();
        println!("{}", serde_json::to_string_pretty(&layout).unwrap());
        assert!(!layout.legends.is_empty());
    }
}
