//! Tests with the real hook. They inject synthetic F13 to F15 events into this session:
//!
//! `cargo test -p snapkey-platform --features native-tests --test native`

#![cfg(windows)]

mod support;

use std::sync::{Mutex, MutexGuard, PoisonError};

use std::time::Duration;

use snapkey_core::{AppliedKind, AppliedPlan, EnginePlan, PlanEntry, Resolution};
use snapkey_platform::{EngineOptions, PlatformError, RemapEngine};
use support::{inject, inject_with, is_down, profile_entry, ObserverHook, Seen, F13, F14, F15};
use windows_sys::Win32::UI::Accessibility::NotifyWinEvent;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    VK_F13, VK_F14, VK_F15, VK_NUMLOCK, VK_PAUSE, VK_RSHIFT,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, EVENT_SYSTEM_FOREGROUND};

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

/// F14 is held before the engine starts, so it is exempt and acts as itself. With F13 remapped
/// to F14, the shared key must stay down until every owner (F13's remap and the exempt F14) is
/// released, whichever order they go up in.
#[test]
fn an_exempt_key_shared_with_a_remap_releases_only_when_all_owners_are_up() {
    let _serial = serial();
    for remap_last in [true, false] {
        let observer = ObserverHook::install(false);
        inject(F14, false); // F14 down before the hook exists.
        observer.next();
        assert!(is_down(VK_F14));

        let engine = started(&[(F13, F14)], false); // F13 acts as F14.

        // F13 goes down and also drives F14, which is already down: nothing is emitted.
        inject(F13, false);
        assert_eq!(observer.drain_keys(), [], "down");
        assert!(is_down(VK_F14));

        // Release whichever owner comes first; F14 must not lift yet.
        let (first, second) = if remap_last { (F14, F13) } else { (F13, F14) };
        inject(first, true);
        assert_eq!(observer.drain_keys(), [], "{remap_last}: first release");
        assert!(is_down(VK_F14), "{remap_last}: still held");

        // Releasing the last owner finally lifts F14.
        inject(second, true);
        assert_eq!(
            observer.drain_keys(),
            [(F14, true)],
            "{remap_last}: last release"
        );
        assert!(!is_down(VK_F14), "{remap_last}: released");

        drop(engine);
        inject(F13, true);
        observer.drain();
    }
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

const GAME: &str = "game.test.exe";
const BLOCKED: &str = "blocked.test.exe";

/// Remaps F15 to F14 by default, applies a group over F13 and F14 in [`GAME`], and blocks
/// [`BLOCKED`].
fn plan(resolution: Resolution) -> EnginePlan {
    EnginePlan {
        default: profile_entry(AppliedKind::Default, &[(F15, F14)], None),
        apps: [
            (
                GAME.into(),
                profile_entry(AppliedKind::Profile, &[], Some((&[F13, F14], resolution))),
            ),
            (
                BLOCKED.into(),
                PlanEntry {
                    applied: AppliedPlan {
                        kind: AppliedKind::Blocked,
                        ..AppliedPlan::default()
                    },
                    profile: None,
                },
            ),
        ]
        .into(),
    }
}

fn started_in(exe: &str, plan: &EnginePlan) -> RemapEngine {
    let mut engine = RemapEngine::new();
    engine.start_plan(plan, EngineOptions::default()).unwrap();
    engine.set_test_foreground(Some(exe)).unwrap();
    engine
}

fn all_up() -> bool {
    [VK_F13, VK_F14, VK_F15].iter().all(|vk| !is_down(*vk))
}

#[test]
fn groups_resolve_live_input() {
    let _serial = serial();
    const DOWN: bool = false;
    const UP: bool = true;
    // F13 and F14 down, one repeat of each, F14 up, F13 up.
    let input = [
        (F13, DOWN),
        (F14, DOWN),
        (F13, DOWN),
        (F14, DOWN),
        (F14, UP),
        (F13, UP),
    ];
    for (resolution, expected, changed) in [
        (
            Resolution::LastInput,
            &[
                (F13, DOWN),
                (F13, UP),
                (F14, DOWN),
                (F14, DOWN),
                (F14, UP),
                (F13, DOWN),
                (F13, UP),
            ][..],
            3,
        ),
        (
            Resolution::FirstInput,
            &[(F13, DOWN), (F13, DOWN), (F13, UP)],
            3,
        ),
        (
            Resolution::Neutral,
            &[(F13, DOWN), (F13, UP), (F13, DOWN), (F13, UP)],
            4,
        ),
    ] {
        let observer = ObserverHook::install(false);
        let engine = started_in(GAME, &plan(resolution));
        for (scan, up) in input {
            inject(scan, up);
        }
        assert_eq!(observer.drain_keys(), expected, "{resolution:?}");
        assert!(all_up());
        let status = engine.status();
        // The other events were passed through, not injected again.
        assert_eq!(status.events_remapped, changed, "{resolution:?}");
        assert_eq!(status.last_error, None);
        assert!(status.applied.unwrap().groups_live);
    }
}

#[test]
fn update_stop_and_app_switch_release_group_keys() {
    let _serial = serial();
    let observer = ObserverHook::install(false);
    let plan = plan(Resolution::LastInput);
    for how in ["update", "stop", "default", "blocked"] {
        let mut engine = started_in(GAME, &plan);
        inject(F13, false);
        inject(F14, false);
        assert_eq!(
            observer.drain_keys(),
            [(F13, false), (F13, true), (F14, false)]
        );
        match how {
            "update" => engine.update_plan(&plan).unwrap(),
            "stop" => engine.stop(),
            "default" => engine.set_test_foreground(None).unwrap(),
            _ => engine.set_test_foreground(Some(BLOCKED)).unwrap(),
        }
        assert_eq!(observer.drain_keys(), [(F14, true)], "{how}");
        assert!(all_up(), "{how}");
        inject(F13, true);
        inject(F14, true);
        assert_eq!(observer.drain_keys(), [(F13, true), (F14, true)], "{how}");
    }
}

#[test]
fn blocked_applications_get_every_key_untouched() {
    let _serial = serial();
    let observer = ObserverHook::install(true);
    let engine = started_in(BLOCKED, &plan(Resolution::LastInput));
    let seen = engine.status().events_seen;
    let input = [
        (F15, false),
        (F13, false),
        (F14, false),
        (F13, true),
        (F14, true),
        (F15, true),
    ];
    for (scan, up) in input {
        inject(scan, up);
    }
    assert_eq!(observer.drain_keys(), input);
    let status = engine.status();
    assert_eq!((status.events_seen, status.events_remapped), (seen, 0));
    assert_eq!(status.active_bindings, 0);
    assert_eq!(status.foreground_exe.as_deref(), Some(BLOCKED));
    assert_eq!(status.applied.unwrap().kind, AppliedKind::Blocked);
}

#[test]
fn foreground_changes_are_reported() {
    let _serial = serial();
    let mut engine = RemapEngine::new();
    let changes = engine.foreground_changes();
    engine
        .start_plan(&plan(Resolution::LastInput), EngineOptions::default())
        .unwrap();
    let next = || changes.recv_timeout(Duration::from_secs(2)).unwrap();
    // The names are lowercased as those of real applications are.
    engine
        .set_test_foreground(Some(&GAME.to_uppercase()))
        .unwrap();
    // The real application may have changed since the start.
    let change = std::iter::from_fn(|| Some(next()))
        .find(|c| c.exe.as_deref() == Some(GAME))
        .unwrap();
    assert_eq!(change.applied.kind, AppliedKind::Profile);
    // Setting the same application again is no change, another one with the same rules is.
    engine.set_test_foreground(Some(GAME)).unwrap();
    engine.set_test_foreground(Some("x.test.exe")).unwrap();
    engine.set_test_foreground(Some("y.test.exe")).unwrap();
    for exe in ["x.test.exe", "y.test.exe"] {
        let change = next();
        assert_eq!(change.exe.as_deref(), Some(exe));
        assert_eq!(change.applied.kind, AppliedKind::Default);
    }

    // A foreground event of Windows makes the engine look up the real application. The event
    // names the window that is in the foreground anyway, so nobody else is misled.
    engine.clear_test_foreground().unwrap();
    // SAFETY: no preconditions; 0 and 0 mean the window itself.
    unsafe { NotifyWinEvent(EVENT_SYSTEM_FOREGROUND, GetForegroundWindow(), 0, 0) };
    let change = next();
    assert_ne!(change.exe.as_deref(), Some("y.test.exe"));
    assert_eq!(change.applied.kind, AppliedKind::Default);

    engine.stop();
    let status = engine.status();
    assert_eq!((status.foreground_exe, status.applied), (None, None));
    drop(engine);
    assert!(changes.recv().is_err());
}
