//! The tray icon, which mirrors the engine state and outlives the window.

use tauri::image::Image;
use tauri::include_image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Wry};

use crate::{app, window};

const ICON_ON: Image<'_> = include_image!("icons/tray-on.ico");
const ICON_OFF: Image<'_> = include_image!("icons/tray-off.ico");

pub struct Tray {
    icon: TrayIcon,
    status: MenuItem<Wry>,
    toggle: MenuItem<Wry>,
}

pub fn create(app: &AppHandle) -> tauri::Result<Tray> {
    let status = MenuItem::with_id(app, "status", "Remapping off", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "Start remapping", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let separator = || PredefinedMenuItem::separator(app);
    let menu = Menu::with_items(
        app,
        &[&status, &separator()?, &open, &toggle, &separator()?, &quit],
    )?;
    let icon = TrayIconBuilder::with_id("main")
        .icon(ICON_OFF)
        .tooltip("SnapKey Advanced")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => window::open(app, None),
            "toggle" => app::toggle_engine(app),
            "quit" => window::close(app, |app| app.exit(0)),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window::open(tray.app_handle(), None);
            }
        })
        .build(app)?;
    Ok(Tray {
        icon,
        status,
        toggle,
    })
}

impl Tray {
    /// Shows the engine state. `bindings` is the number of active or, when off, of available
    /// ones. Failures are ignored: the tray is recreated by nothing we could do here.
    pub fn show(&self, running: bool, bindings: usize) {
        let text = describe(running, bindings);
        let _ = self
            .icon
            .set_icon(Some(if running { ICON_ON } else { ICON_OFF }));
        let _ = self
            .icon
            .set_tooltip(Some(format!("SnapKey Advanced \u{2014} remapping {text}")));
        let _ = self.status.set_text(format!("Remapping {text}"));
        let _ = self.toggle.set_text(if running {
            "Stop remapping"
        } else {
            "Start remapping"
        });
    }
}

fn describe(running: bool, bindings: usize) -> String {
    let state = if running { "on" } else { "off" };
    let noun = if bindings == 1 { "binding" } else { "bindings" };
    format!("{state} ({bindings} {noun})")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts() {
        assert_eq!(describe(true, 3), "on (3 bindings)");
        assert_eq!(describe(false, 1), "off (1 binding)");
    }
}
