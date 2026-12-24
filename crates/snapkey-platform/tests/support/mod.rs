//! Shared by the native tests and the latency benchmark: injects synthetic events for keys
//! that ordinary keyboards do not have, and observes what reaches the end of the hook chain.

#![allow(dead_code)]

use std::cell::RefCell;
use std::mem::size_of;
use std::ptr::{null, null_mut};
use std::sync::mpsc;
use std::thread::JoinHandle;
use std::time::Duration;

use snapkey_core::{AppliedKind, AppliedPlan, GroupPlan, PlanEntry, ProfilePlan, Resolution};
use snapkey_platform::SYNTHETIC_SOURCE_MARKER;
use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows_sys::Win32::System::Threading::{
    GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_TIME_CRITICAL,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY,
    KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, PeekMessageW, PostThreadMessageW, SetWindowsHookExW,
    UnhookWindowsHookEx, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_EXTENDED, LLKHF_INJECTED, LLKHF_UP, MSG,
    PM_NOREMOVE, WH_KEYBOARD_LL, WM_QUIT,
};

pub const F13: u16 = 0x64;
pub const F14: u16 = 0x65;
pub const F15: u16 = 0x66;

/// A plan entry with remaps and at most one key group.
pub fn profile_entry(
    kind: AppliedKind,
    remaps: &[(u16, u16)],
    group: Option<(&[u16], Resolution)>,
) -> PlanEntry {
    PlanEntry {
        applied: AppliedPlan {
            kind,
            groups_live: group.is_some(),
            ..AppliedPlan::default()
        },
        profile: Some(ProfilePlan {
            remaps: remaps.to_vec(),
            groups: group
                .into_iter()
                .map(|(keys, resolution)| GroupPlan {
                    keys: keys.to_vec(),
                    resolution,
                })
                .collect(),
        }),
    }
}

/// An injected event as the observer hook sees it.
#[derive(Debug, Clone, Copy)]
pub struct Seen {
    pub vk: u32,
    pub scan: u32,
    pub extended: bool,
    pub up: bool,
    pub ticks: i64,
}

impl Seen {
    pub fn key(&self) -> (u16, bool) {
        (self.scan as u16, self.up)
    }
}

struct Observer {
    swallow: bool,
    events: mpsc::Sender<Seen>,
}

thread_local! {
    static OBSERVER: RefCell<Option<Observer>> = const { RefCell::new(None) };
}

/// Second low-level hook. Install it *before* the engine: the newest hook runs first, so this
/// one sees what the engine lets through or emits. It records only events that carry the
/// injected flag, so every recorded event also proves that flag.
pub struct ObserverHook {
    thread: Option<JoinHandle<()>>,
    thread_id: u32,
    pub events: mpsc::Receiver<Seen>,
}

impl ObserverHook {
    /// `swallow` keeps the observed events from the rest of the system.
    pub fn install(swallow: bool) -> Self {
        let (events, received) = mpsc::channel();
        let (ready, started) = mpsc::channel();
        let thread = std::thread::spawn(move || {
            OBSERVER.set(Some(Observer { swallow, events }));
            let mut msg = MSG::default();
            // SAFETY: valid pointers; `observe` has the required signature and the hook is
            // removed on the same thread before it ends.
            unsafe {
                SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
                PeekMessageW(&mut msg, null_mut(), 0, 0, PM_NOREMOVE);
                let hook =
                    SetWindowsHookExW(WH_KEYBOARD_LL, Some(observe), GetModuleHandleW(null()), 0);
                assert!(!hook.is_null(), "observer hook not installed");
                ready.send(GetCurrentThreadId()).unwrap();
                while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {}
                UnhookWindowsHookEx(hook);
            }
        });
        Self {
            thread_id: started.recv().expect("observer failed to start"),
            thread: Some(thread),
            events: received,
        }
    }

    pub fn next(&self) -> Seen {
        self.events
            .recv_timeout(Duration::from_secs(2))
            .expect("no event observed")
    }

    /// All events until the chain has been quiet for a while.
    pub fn drain(&self) -> Vec<Seen> {
        std::iter::from_fn(|| self.events.recv_timeout(Duration::from_millis(100)).ok()).collect()
    }

    pub fn drain_keys(&self) -> Vec<(u16, bool)> {
        self.drain().iter().map(Seen::key).collect()
    }
}

impl Drop for ObserverHook {
    fn drop(&mut self) {
        // SAFETY: a plain message without pointers.
        unsafe { PostThreadMessageW(self.thread_id, WM_QUIT, 0, 0) };
        let _ = self.thread.take().unwrap().join();
    }
}

unsafe extern "system" fn observe(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for HC_ACTION, `lparam` points to a KBDLLHOOKSTRUCT.
        let info = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
        // Real typing during a test is neither recorded nor held up.
        if info.flags & LLKHF_INJECTED != 0 && is_test_key(info.scanCode) {
            let ticks = now();
            let swallow = OBSERVER.with_borrow(|o| {
                o.as_ref().is_some_and(|o| {
                    let _ = o.events.send(Seen {
                        vk: info.vkCode,
                        scan: info.scanCode,
                        extended: info.flags & LLKHF_EXTENDED != 0,
                        up: info.flags & LLKHF_UP != 0,
                        ticks,
                    });
                    o.swallow
                })
            });
            if swallow {
                return 1;
            }
        }
    }
    // SAFETY: forwards the arguments unchanged.
    unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) }
}

/// F13 to F15, plus the keys whose hook representation a test looks at.
fn is_test_key(scan: u32) -> bool {
    matches!(scan as u16, F13 | F14 | F15 | 0x36 | 0x45)
}

/// Injects an event the engine treats as physical.
pub fn inject(scan: u16, up: bool) {
    inject_with(0, scan, up, SYNTHETIC_SOURCE_MARKER);
}

/// Injects by scancode if `vk` is 0. An `0xE0` prefix in `scan` sets the extended flag.
pub fn inject_with(vk: u16, scan: u16, up: bool, marker: usize) {
    let kind = if vk == 0 { KEYEVENTF_SCANCODE } else { 0 }
        | if scan > 0xFF {
            KEYEVENTF_EXTENDEDKEY
        } else {
            0
        };
    let input = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan & 0xFF,
                dwFlags: kind | if up { KEYEVENTF_KEYUP } else { 0 },
                time: 0,
                dwExtraInfo: marker,
            },
        },
    };
    // SAFETY: one initialized INPUT of the size passed.
    let sent = unsafe { SendInput(1, &input, size_of::<INPUT>() as i32) };
    assert_eq!(sent, 1, "SendInput was blocked");
}

pub fn is_down(vk: u16) -> bool {
    // SAFETY: no preconditions.
    unsafe { GetAsyncKeyState(i32::from(vk)) < 0 }
}

pub fn now() -> i64 {
    let mut value = 0;
    // SAFETY: valid out pointer.
    unsafe { QueryPerformanceCounter(&mut value) };
    value
}

pub fn frequency() -> i64 {
    let mut value = 0;
    // SAFETY: valid out pointer.
    unsafe { QueryPerformanceFrequency(&mut value) };
    value
}
