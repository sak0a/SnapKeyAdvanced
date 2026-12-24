//! Tauri shell of SnapKey Advanced: IPC commands, tray, window lifecycle, config storage.
//!
//! Lock order: config store, then engine. Nothing waits for the main thread while holding
//! either lock, because the main thread takes both to update the tray.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod commands;
mod config_store;
mod elevation;
mod engine;
mod error;
mod layout;
mod system_remap;
mod tray;
mod window;

fn main() {
    // The elevated helper performs one registry write and exits. It must not reach the app,
    // whose single-instance check would forward it to the running instance.
    if let Some(code) = elevation::run_if_requested(std::env::args_os().skip(1)) {
        std::process::exit(code);
    }
    app::run();
}
