//! The main window. It exists only while it is open: closing destroys it, which ends the
//! WebView2 processes, and the tray opens a new one.

use std::sync::Mutex;
use std::time::Duration;

use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::app::{lock, AppState};

pub const LABEL: &str = "main";

/// Asks an open window to show a view; the payload is its id. A new window gets the view as
/// the URL fragment instead, since it cannot listen yet.
const NAVIGATE_EVENT: &str = "app://navigate";

/// The view a window shows unless asked for another one.
const START_VIEW: &str = "bindings";

/// The UI saves edits with a short delay. A closing window stays alive, hidden, this long.
const FLUSH_TIME: Duration = Duration::from_millis(500);

/// Serializes opening and closing. Never locked on the main thread, which does the work.
#[derive(Default)]
pub struct WindowGate(Mutex<()>);

/// Shows the window, creating it if needed. Returns immediately.
pub fn open(app: &AppHandle, view: Option<&'static str>) {
    let app = app.clone();
    // Creating a webview from an event handler deadlocks on Windows.
    std::thread::spawn(move || {
        let gate = app.state::<WindowGate>();
        let _guard = lock(&gate.0);
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            if let Some(view) = view {
                let _ = window.emit(NAVIGATE_EVENT, view);
            }
        } else if let Err(e) = create(&app, view) {
            app.dialog()
                .message(format!(
                    "The window could not be opened. Microsoft Edge WebView2 may be missing.\n\n{e}"
                ))
                .title("SnapKey Advanced")
                .kind(MessageDialogKind::Error)
                .show(|_| {});
        }
    });
}

fn create(app: &AppHandle, view: Option<&str>) -> tauri::Result<()> {
    // Without a fragment the UI may introduce itself, so only the first window after the
    // config was created comes without one.
    let first_run = view.is_none() && lock(&app.state::<AppState>().store).take_created();
    let url = if first_run {
        "index.html".into()
    } else {
        format!("index.html#{}", view.unwrap_or(START_VIEW))
    };
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App(url.into()))
        .title("SnapKey Advanced")
        .inner_size(1040.0, 680.0)
        .min_inner_size(820.0, 560.0)
        .center()
        // The UI draws its own title bar. The shadow also brings rounded corners and the
        // invisible borders for resizing.
        .decorations(false)
        .shadow(true)
        // Shown once loaded, so that it does not flash white.
        .visible(false)
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished {
                let _ = window.show();
                let _ = window.set_focus();
            }
        })
        .on_navigation(is_app_url)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    Ok(())
}

/// The window never leaves the app, for example through a dropped file.
fn is_app_url(url: &Url) -> bool {
    match (url.scheme(), url.host_str()) {
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost")) => true,
        ("http", Some("localhost")) => cfg!(debug_assertions) && url.port() == Some(1420),
        _ => false,
    }
}

/// Hides the window, lets the UI save, destroys it, then runs `then`. Returns immediately.
pub fn close(app: &AppHandle, then: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    std::thread::spawn(move || {
        let gate = app.state::<WindowGate>();
        let _guard = lock(&gate.0);
        if let Some(window) = app.get_webview_window(LABEL) {
            let _ = window.hide();
            std::thread::sleep(FLUSH_TIME);
            let _ = window.destroy();
            // Destruction is asynchronous, and the label must be free for the next window.
            for _ in 0..200 {
                if app.get_webview_window(LABEL).is_none() {
                    break;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        then(&app);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_is_limited_to_the_app() {
        let allowed = |url: &str| is_app_url(&url.parse().unwrap());
        assert!(allowed("http://tauri.localhost/index.html#engine"));
        assert!(allowed("tauri://localhost/"));
        assert!(!allowed("https://example.com/"));
        assert!(!allowed("file:///C:/config.json"));
        assert!(!allowed("http://localhost:8080/"));
    }
}
