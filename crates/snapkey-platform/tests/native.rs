//! Tests with the real hook. They inject synthetic F13 to F15 events into this session:
//!
//! `cargo test -p snapkey-platform --features native-tests --test native`

#![cfg(windows)]

mod support;

use std::sync::{Mutex, MutexGuard, PoisonError};

use snapkey_platform::{EngineOptions, PlatformError, RemapEngine};
use support::{inject, inject_with, is_down, ObserverHook, Seen, F13, F14, F15};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    VK_F13, VK_F14, VK_F15, VK_NUMLOCK, VK_PAUSE, VK_RSHIFT,
};

/// The keyboard is global, so tests take turns.
fn serial() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(PoisonError::into_inner)
}

fn started(pairs: &[(u16, u16)], diagnostics: bool) -> RemapEngine {
    let mut engine = RemapEngine::new();
    engine.start(pairs, EngineOptions { diagnostics }).unwrap();
    engine
}

#[test]
fn remaps_press_repeat_and_release() {
    let _serial = serial();
    let observer = ObserverHook::install(true);
    let mut engine = started(&[(F13, F14)], false);

    for up in [false, false, true] {
        inject(F13, up);
    }
    let seen = observer.drain();
    let keys: Vec<_> = seen.iter().map(Seen::key).collect();
    assert_eq!(keys, [(F14, false), (F14, false), (F14, true)]);
    assert!(seen.iter().all(|e| !e.extended));

    inject(F15, false);
    inject(F15, true);
    assert_eq!(observer.drain_keys(), [(F15, false), (F15, true)]);

    let status = engine.status();
    assert!(status.running);
    assert_eq!(status.active_bindings, 1);
    assert!(status.events_seen >= 5);
    assert_eq!(status.events_remapped, 3);
    assert_eq!((status.avg_hook_micros, status.last_error), (None, None));

    engine.stop();
    inject(F13, false);
    inject(F13, true);
    assert_eq!(observer.drain_keys(), [(F13, false), (F13, true)]);
    let status = engine.status();
    assert!(!status.running);
    assert_eq!((status.active_bindings, status.events_remapped), (0, 3));
}

#[test]
fn input_injected_by_other_software_is_left_alone() {
    let _serial = serial();
    let observer = ObserverHook::install(true);
    let engine = started(&[(F13, F14)], false);
    inject_with(0, F13, false, 0);
    inject_with(0, F13, true, 0);
    assert_eq!(observer.drain_keys(), [(F13, false), (F13, true)]);
    assert_eq!(engine.status().events_remapped, 0);
}

#[test]
fn swap_does_not_loop() {
    let _serial = serial();
    let observer = ObserverHook::install(true);
    let _engine = started(&[(F13, F14), (F14, F13)], false);
    for (scan, up) in [(F13, false), (F14, false), (F13, true), (F14, true)] {
        inject(scan, up);
    }
    assert_eq!(
        observer.drain_keys(),
        [(F14, false), (F13, false), (F14, true), (F13, true)]
    );
}

#[test]
fn held_keys_are_released_on_update_stop_and_drop() {
    let _serial = serial();
    let observer = ObserverHook::install(false);
    let mut engine = started(&[(F13, F14)], false);

    inject(F13, false);
    assert_eq!(observer.next().key(), (F14, false));
    assert!(is_down(VK_F14) && !is_down(VK_F13));

    engine.update(&[(F13, F15)]).unwrap();
    assert_eq!(observer.next().key(), (F14, true));
    assert!(!is_down(VK_F14));

    // The key is still held: its auto-repeat uses the new mapping.
    inject(F13, false);
    assert_eq!(observer.next().key(), (F15, false));
    engine.stop();
    assert_eq!(observer.next().key(), (F15, true));
    inject(F13, true);
    assert_eq!(observer.next().key(), (F13, true));

    let engine = started(&[(F13, F14)], false);
    inject(F13, false);
    drop(engine);
    assert_eq!(observer.drain_keys(), [(F14, false), (F14, true)]);
    inject(F13, true);
    observer.drain();
    assert!([VK_F13, VK_F14, VK_F15].iter().all(|vk| !is_down(*vk)));
}

#[test]
fn key_held_before_start_is_released_as_itself() {
    let _serial = serial();
    let observer = ObserverHook::install(false);
    inject(F13, false);
    observer.next();
    assert!(is_down(VK_F13));

    let _engine = started(&[(F13, F14)], false);
    inject(F13, false);
    inject(F13, true);
    assert_eq!(observer.drain_keys(), [(F13, false), (F13, true)]);
    assert!(!is_down(VK_F13));

    inject(F13, false);
    inject(F13, true);
    assert_eq!(observer.drain_keys(), [(F14, false), (F14, true)]);
}

#[test]
fn lifecycle_errors_diagnostics_and_restart() {
    let _serial = serial();
    let observer = ObserverHook::install(true);
    let mut engine = started(&[(F13, F14)], true);
    let options = EngineOptions::default();
    assert_eq!(
        engine.start(&[], options),
        Err(PlatformError::AlreadyRunning)
    );
    // Twice: a refused start must not free the slot.
    for _ in 0..2 {
        assert_eq!(
            RemapEngine::new().start(&[], options),
            Err(PlatformError::AlreadyRunning)
        );
    }
    assert!(engine.update(&[(F13, F13)]).is_err());
    assert_eq!(engine.status().active_bindings, 1);

    inject(F13, false);
    inject(F13, true);
    assert_eq!(observer.drain_keys(), [(F14, false), (F14, true)]);
    let status = engine.status();
    assert!(status.avg_hook_micros.unwrap() > 0.0);
    assert!(status.max_hook_micros >= status.avg_hook_micros);

    for _ in 0..20 {
        engine.stop();
        engine.start(&[(F13, F14)], options).unwrap();
    }
    assert_eq!(engine.status().events_remapped, 0);
}

/// Checks the facts the slot computation relies on. Only sends key-ups, which do nothing.
#[test]
fn windows_reports_special_keys_as_expected() {
    let _serial = serial();
    let observer = ObserverHook::install(true);
    // (injected virtual key, scancode, extended flag and virtual key the hook sees)
    for (vk, scan, extended, reported) in [
        (0, 0x36, true, VK_RSHIFT),
        (0, 0x45, false, VK_NUMLOCK),
        (VK_PAUSE, 0x45, false, VK_PAUSE),
    ] {
        inject_with(vk, scan, true, 0);
        let seen = observer.next();
        assert_eq!(
            (seen.scan as u16, seen.extended, seen.vk as u16),
            (scan, extended, reported)
        );
    }
}
