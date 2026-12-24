//! Application setup, shared state and lifecycle.

use std::sync::{Mutex, MutexGuard, PoisonError};

use snapkey_core::{effective_remaps, LayoutSetting};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};

use crate::commands;
use crate::config_store::ConfigStore;
use crate::engine::{Engine, EngineStatus};
use crate::system_remap::SystemRemap;
use crate::window::WindowGate;
use crate::{layout, tray, window};

const STATUS_EVENT: &str = "engine://status";

pub struct AppState {
    pub store: Mutex<ConfigStore>,
    pub engine: Mutex<Engine>,
    /// Locked for as long as an elevation prompt is open.
    pub system_remap: Mutex<SystemRemap>,
    last_published: Mutex<Option<EngineStatus>>,
}

pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            window::open(app, None);
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::load_config,
            commands::save_config,
            commands::reset_config,
            commands::parse_config_text,
            commands::import_config_from_file,
            commands::export_config_to_file,
            commands::simulate,
            commands::engine_status,
            commands::engine_start,
            commands::engine_stop,
            commands::list_prohibition_advisories,
            commands::system_remap_status,
            commands::system_remap_apply,
            commands::system_remap_clear,
            commands::open_config_folder,
            commands::detect_keyboard_layout,
        ])
        .setup(|app| {
            setup(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                window::close(window.app_handle(), |_| {});
            }
        })
        .build(tauri::generate_context!())
        .expect("the application could not be initialized")
        .run(|app, event| match event {
            // `code` is `None` when the last window closed and `Some` for Quit.
            RunEvent::ExitRequested {
                code: None, api, ..
            } if closes_to_tray(app) => api.prevent_exit(),
            RunEvent::Exit => {
                let state = app.state::<AppState>();
                lock(&state.engine).stop();
                // Lets a save in progress finish.
                drop(lock(&state.store));
            }
            _ => {}
        });
}

fn setup(app: &AppHandle) -> tauri::Result<()> {
    let legacy_config = std::env::current_exe()
        .ok()
        .map(|exe| exe.with_file_name("config.json"));
    let mut store = ConfigStore::new(
        &app.path().app_config_dir()?,
        legacy_config,
        layout::resolve(LayoutSetting::Auto),
    );
    // A failure is reported by `load_config`, which tries again.
    let loaded = store.load().is_ok();
    let hidden = loaded && store.config().settings.start_minimized;

    app.manage(AppState {
        store: Mutex::new(store),
        engine: Mutex::new(Engine::new()),
        system_remap: Mutex::default(),
        last_published: Mutex::default(),
    });
    app.manage(WindowGate::default());
    app.manage(tray::create(app)?);
    watch_foreground(app);
    publish(app);
    if !hidden {
        window::open(app, None);
    }
    Ok(())
}

/// Subscribes once to the engine's foreground-application changes and republishes the status on
/// each one, so the UI sees auto-switching between app rules while the engine runs. The
/// subscription survives engine restarts; the thread ends when the engine is dropped at exit.
fn watch_foreground(app: &AppHandle) {
    let receiver = lock(&app.state::<AppState>().engine).foreground_changes();
    let app = app.clone();
    std::thread::spawn(move || {
        // `publish` coalesces: a change that leaves the status identical emits nothing.
        while receiver.recv().is_ok() {
            publish(&app);
        }
    });
}

fn closes_to_tray(app: &AppHandle) -> bool {
    lock(&app.state::<AppState>().store)
        .config()
        .settings
        .close_to_tray
}

/// Brings the tray up to date and emits `engine://status` if the state changed. Call it after
/// every change to the engine or config, without holding locks.
///
/// Everything happens on the main thread and reads the state there, so concurrent changes
/// cannot publish an outdated state last.
pub fn publish(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let state = handle.state::<AppState>();
        let available = lock(&state.store)
            .config()
            .active_profile()
            .map_or(0, |p| effective_remaps(p).len());
        let (running, status) = {
            let engine = lock(&state.engine);
            (engine.is_running(), engine.status())
        };
        handle.state::<tray::Tray>().show(
            running,
            if running {
                status.active_bindings
            } else {
                available
            },
        );
        let mut last = lock(&state.last_published);
        // The first call only sets the starting point.
        if last.as_ref().is_some_and(|last| status.differs_from(last)) {
            let _ = handle.emit(STATUS_EVENT, &status);
        }
        *last = Some(status);
    });
}

/// The tray's Start/Stop item. Without consent in this session it only shows the engine view.
pub fn toggle_engine(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let shown = {
            let store = lock(&state.store);
            let mut engine = lock(&state.engine);
            if engine.is_running() {
                engine.stop();
                true
            } else {
                engine.has_consent() && engine.start(store.config()).is_ok()
            }
        };
        publish(&app);
        if !shown {
            window::open(&app, Some("engine"));
        }
    });
}
