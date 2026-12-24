//! Session engine: a `WH_KEYBOARD_LL` hook on its own thread that answers with `SendInput`.
//!
//! Windows calls a low-level hook on the thread that installed it, while that thread waits for
//! messages. Table swaps are messages to the same thread, so the callback and a swap can never
//! overlap. That makes swaps atomic and lets the hot path use plain memory reads: no locks and
//! no atomic read-modify-write.

use std::cell::Cell;
use std::mem::size_of;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::Duration;

use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows_sys::Win32::System::Threading::{
    GetCurrentThread, GetCurrentThreadId, SetThreadInformation, SetThreadPriority,
    ThreadPowerThrottling, THREAD_POWER_THROTTLING_CURRENT_VERSION,
    THREAD_POWER_THROTTLING_EXECUTION_SPEED, THREAD_POWER_THROTTLING_STATE,
    THREAD_PRIORITY_TIME_CRITICAL,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyboardLayout, MapVirtualKeyExW, SendInput, INPUT, INPUT_0,
    INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
    MAPVK_VSC_TO_VK_EX, VK_PAUSE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, PeekMessageW,
    PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, HC_ACTION, HHOOK, KBDLLHOOKSTRUCT,
    LLKHF_EXTENDED, LLKHF_INJECTED, LLKHF_UP, MSG, PM_NOREMOVE, WH_KEYBOARD_LL, WM_APP, WM_QUIT,
};

use super::last_error;
use crate::remap::{decide, Action, Held, KeyEvent, Table, SC_PAUSE};
use crate::{EngineOptions, EngineSnapshot, PlatformError};

/// `dwExtraInfo` of events this engine emits ("SNAP").
const OWN_EVENT_MARKER: usize = 0x534E_4150;

/// `dwExtraInfo` with which tests inject events that the engine treats as physical ("TEST").
/// Exists only with the `native-tests` feature.
#[cfg(feature = "native-tests")]
pub const SYNTHETIC_SOURCE_MARKER: usize = 0x5445_5354;

/// Tells the hook thread to look into its update channel.
const WM_UPDATES: u32 = WM_APP + 1;

/// One engine per process: a second hook would see the first one's leftovers.
static ACTIVE: AtomicBool = AtomicBool::new(false);

/// Resets [`ACTIVE`] when the hook thread ends, however it ends.
struct ActiveGuard;

impl ActiveGuard {
    fn acquire() -> Option<Self> {
        // Not `then_some`: that would build, and drop, a guard even when none was acquired.
        if ACTIVE.swap(true, Relaxed) {
            None
        } else {
            Some(Self)
        }
    }
}

impl Drop for ActiveGuard {
    fn drop(&mut self) {
        ACTIVE.store(false, Relaxed);
    }
}

/// Written only by the hook thread, read by anyone. Never contains key identity.
#[derive(Default)]
struct Stats {
    seen: AtomicU64,
    remapped: AtomicU64,
    send_failures: AtomicU64,
    timed: AtomicU64,
    total_ticks: AtomicU64,
    max_ticks: AtomicU64,
}

/// Adds to a counter that has a single writer, which makes a locked instruction unnecessary.
#[inline(always)]
fn add(counter: &AtomicU64, n: u64) {
    counter.store(counter.load(Relaxed).wrapping_add(n), Relaxed);
}

struct HookState {
    table: Table,
    held: Held,
    diagnostics: bool,
    stats: Arc<Stats>,
}

thread_local! {
    /// State for the callback, which gets no user pointer. Null outside of the hook's lifetime.
    static STATE: Cell<*const HookState> = const { Cell::new(null()) };
}

struct Update {
    table: Table,
    done: mpsc::Sender<()>,
}

/// A running hook thread.
pub(crate) struct Session {
    thread: Option<JoinHandle<()>>,
    thread_id: u32,
    updates: mpsc::Sender<Update>,
    stats: Arc<Stats>,
}

impl Session {
    pub(crate) fn start(table: Table, options: EngineOptions) -> Result<Self, PlatformError> {
        let guard = ActiveGuard::acquire().ok_or(PlatformError::AlreadyRunning)?;
        let stats = Arc::new(Stats::default());
        let state = HookState {
            table: Table::empty(),
            held: Held::new(),
            diagnostics: options.diagnostics,
            stats: Arc::clone(&stats),
        };
        let (updates, update_queue) = mpsc::channel();
        let (ready, started) = mpsc::channel();
        let thread = std::thread::Builder::new()
            .name("snapkey-hook".into())
            .spawn(move || {
                let _guard = guard;
                hook_thread(&state, &table, &update_queue, &ready);
            })
            .map_err(|e| PlatformError::Os {
                operation: "CreateThread",
                code: e.raw_os_error().unwrap_or(0) as u32,
            })?;
        match started.recv() {
            Ok(Ok(thread_id)) => Ok(Self {
                thread: Some(thread),
                thread_id,
                updates,
                stats,
            }),
            failed => {
                let _ = thread.join();
                Err(match failed {
                    Ok(Err(e)) => e,
                    _ => PlatformError::NotRunning,
                })
            }
        }
    }

    pub(crate) fn update(&self, table: Table) -> Result<(), PlatformError> {
        let (done, finished) = mpsc::channel();
        self.updates
            .send(Update { table, done })
            .map_err(|_| PlatformError::NotRunning)?;
        self.post(WM_UPDATES)?;
        finished.recv().map_err(|_| PlatformError::NotRunning)
    }

    pub(crate) fn stop(mut self) -> EngineSnapshot {
        self.shut_down();
        self.snapshot()
    }

    pub(crate) fn is_running(&self) -> bool {
        self.thread.as_ref().is_some_and(|t| !t.is_finished())
    }

    pub(crate) fn snapshot(&self) -> EngineSnapshot {
        let s = &self.stats;
        let timed = s.timed.load(Relaxed);
        let micros = |ticks: f64| (timed > 0).then(|| ticks * 1e6 / ticks_per_second());
        let send_failures = s.send_failures.load(Relaxed);
        let running = self.is_running();
        EngineSnapshot {
            running,
            active_bindings: 0,
            events_seen: s.seen.load(Relaxed),
            events_remapped: s.remapped.load(Relaxed),
            avg_hook_micros: micros(s.total_ticks.load(Relaxed) as f64 / timed.max(1) as f64),
            max_hook_micros: micros(s.max_ticks.load(Relaxed) as f64),
            last_error: if !running && self.thread.is_some() {
                Some("the keyboard hook thread ended unexpectedly".into())
            } else if send_failures > 0 {
                Some(format!(
                    "Windows rejected {send_failures} mapped key events"
                ))
            } else {
                None
            },
        }
    }

    fn post(&self, message: u32) -> Result<(), PlatformError> {
        // SAFETY: a plain message without pointers. A stale thread ID makes the call fail.
        if unsafe { PostThreadMessageW(self.thread_id, message, 0, 0) } == 0 {
            return Err(last_error("PostThreadMessageW"));
        }
        Ok(())
    }

    fn shut_down(&mut self) {
        if let Some(thread) = self.thread.take() {
            // Posting fails while the message queue is full; that passes.
            while !thread.is_finished() && self.post(WM_QUIT).is_err() {
                std::thread::sleep(Duration::from_millis(1));
            }
            let _ = thread.join();
        }
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.shut_down();
    }
}

/// Owns the installed hook and [`STATE`], and undoes both.
struct InstalledHook<'a> {
    handle: HHOOK,
    state: &'a HookState,
}

impl<'a> InstalledHook<'a> {
    fn install(state: &'a HookState) -> Result<Self, PlatformError> {
        STATE.set(state);
        // SAFETY: `hook_proc` has the required signature and lives in this module. `STATE`
        // points to `state`, which outlives the hook because `Self` borrows it.
        let handle = unsafe {
            SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook_proc), GetModuleHandleW(null()), 0)
        };
        if handle.is_null() {
            let error = last_error("SetWindowsHookExW");
            STATE.set(null());
            return Err(error);
        }
        Ok(Self { handle, state })
    }
}

impl Drop for InstalledHook<'_> {
    fn drop(&mut self) {
        // SAFETY: the handle came from SetWindowsHookExW and is removed only here.
        unsafe { UnhookWindowsHookEx(self.handle) };
        STATE.set(null());
        release(self.state.held.drain(), &self.state.stats);
    }
}

fn hook_thread(
    state: &HookState,
    initial: &Table,
    updates: &mpsc::Receiver<Update>,
    ready: &mpsc::Sender<Result<u32, PlatformError>>,
) {
    prioritize_current_thread();

    let mut message = MSG::default();
    // SAFETY: `message` is a valid out pointer. This creates the thread's message queue, so
    // that nothing posted after `ready` gets lost.
    unsafe { PeekMessageW(&mut message, null_mut(), 0, 0, PM_NOREMOVE) };

    // Installed with an empty table: until `apply_table` ran, events just pass.
    let hook = match InstalledHook::install(state) {
        Ok(hook) => hook,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    apply_table(state, initial);
    // SAFETY: no preconditions.
    let _ = ready.send(Ok(unsafe { GetCurrentThreadId() }));

    // Hook callbacks run inside GetMessageW. It returns 0 for WM_QUIT and -1 on failure.
    // SAFETY: `message` is a valid out pointer.
    while unsafe { GetMessageW(&mut message, null_mut(), 0, 0) } > 0 {
        if message.message == WM_UPDATES {
            while let Ok(update) = updates.try_recv() {
                apply_table(state, &update.table);
                let _ = update.done.send(());
            }
        }
    }
    drop(hook);
}

/// Keeps other threads from delaying key events.
///
/// Every keystroke of the whole system waits for this thread, so it must be scheduled the
/// moment an event arrives, also under full CPU load. `THREAD_PRIORITY_TIME_CRITICAL` does that
/// and is safe here, as the thread sleeps except for a few microseconds per event. The priority
/// class of the process and the system timer resolution stay untouched: the first would affect
/// unrelated threads, the second is irrelevant because nothing here waits on a timer.
///
/// Opting out of execution-speed throttling matters because Windows may run background
/// processes, such as an app minimized to the tray, at reduced clock speed.
///
/// Both are optimizations, hence failures are ignored.
fn prioritize_current_thread() {
    let throttling = THREAD_POWER_THROTTLING_STATE {
        Version: THREAD_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: THREAD_POWER_THROTTLING_EXECUTION_SPEED,
        StateMask: 0,
    };
    // SAFETY: the pseudo handle is always valid, and the pointer and size describe `throttling`.
    unsafe {
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
        SetThreadInformation(
            GetCurrentThread(),
            ThreadPowerThrottling,
            (&raw const throttling).cast(),
            size_of::<THREAD_POWER_THROTTLING_STATE>() as u32,
        );
    }
}

/// Swaps in a new table and releases keys that the old one holds down.
fn apply_table(state: &HookState, table: &Table) {
    // Keys that are down on their own account keep acting as themselves until released.
    let already_down: Vec<u16> = table
        .sources()
        .filter(|sc| !state.held.is_target_down(*sc) && is_key_down(*sc))
        .collect();
    // From here to `release` nothing can call into the hook.
    let to_release = state.held.drain();
    state.table.copy_from(table);
    for scancode in already_down {
        state.held.pass_until_up(scancode);
    }
    release(to_release, &state.stats);
}

fn release(targets: Vec<u16>, stats: &Stats) {
    for scancode in targets {
        if !send_key(scancode, true) {
            add(&stats.send_failures, 1);
        }
    }
}

/// Whether applications currently see this key as down.
fn is_key_down(scancode: u16) -> bool {
    // SAFETY: none of these calls has preconditions; a null window or process is permitted.
    unsafe {
        // The virtual key depends on the layout of the window that receives input.
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), null_mut());
        let layout = GetKeyboardLayout(thread);
        let vk = MapVirtualKeyExW(u32::from(scancode), MAPVK_VSC_TO_VK_EX, layout);
        vk != 0 && GetAsyncKeyState(vk as i32) < 0
    }
}

/// Emits one key event. It carries the OS's injected flag like any `SendInput` event.
#[inline(always)]
fn send_key(scancode: u16, up: bool) -> bool {
    let up_flag = if up { KEYEVENTF_KEYUP } else { 0 };
    let (vk, scan, flags) = if scancode == SC_PAUSE {
        // KEYEVENTF_SCANCODE cannot express the E1 prefix.
        (VK_PAUSE, 0x45, up_flag)
    } else if scancode & 0xFF00 != 0 {
        let flags = KEYEVENTF_SCANCODE | KEYEVENTF_EXTENDEDKEY | up_flag;
        (0, scancode & 0xFF, flags)
    } else {
        (0, scancode, KEYEVENTF_SCANCODE | up_flag)
    };
    let input = INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: OWN_EVENT_MARKER,
            },
        },
    };
    // SAFETY: one initialized INPUT of the size passed.
    unsafe { SendInput(1, &input, size_of::<INPUT>() as i32) == 1 }
}

/// Whether an event comes from a keyboard. Injected events, our own included, are left alone.
#[inline(always)]
fn is_physical(info: &KBDLLHOOKSTRUCT) -> bool {
    if info.dwExtraInfo == OWN_EVENT_MARKER {
        return false;
    }
    #[cfg(feature = "native-tests")]
    if info.dwExtraInfo == SYNTHETIC_SOURCE_MARKER {
        return true;
    }
    info.flags & LLKHF_INJECTED == 0
}

/// The hot path. For an unmapped key it does a few compares, one table read and one counter
/// update before passing the event on; a mapped key costs one `SendInput` more.
unsafe extern "system" fn hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // SAFETY: for HC_ACTION, `lparam` points to a KBDLLHOOKSTRUCT for the whole call.
        let info = unsafe { &*(lparam as *const KBDLLHOOKSTRUCT) };
        if is_physical(info) {
            // SAFETY: `STATE` is null or points to the state that `InstalledHook` borrows. It
            // is accessed only by this thread and only through shared references.
            if let Some(state) = unsafe { STATE.get().as_ref() } {
                if handle_event(state, info) {
                    return 1;
                }
            }
        }
    }
    // SAFETY: forwards the arguments unchanged; Windows ignores the hook handle.
    unsafe { CallNextHookEx(null_mut(), code, wparam, lparam) }
}

/// Processes a physical event and returns whether to swallow it.
#[inline(always)]
fn handle_event(state: &HookState, info: &KBDLLHOOKSTRUCT) -> bool {
    let started = if state.diagnostics { ticks() } else { 0 };
    let stats = &*state.stats;
    add(&stats.seen, 1);
    // LLKHF_UP covers WM_KEYUP and WM_SYSKEYUP alike.
    let event = KeyEvent {
        vk: info.vkCode,
        scan: info.scanCode,
        extended: info.flags & LLKHF_EXTENDED != 0,
        up: info.flags & LLKHF_UP != 0,
    };
    let swallow = match decide(&state.table, &state.held, event) {
        Action::PassThrough => false,
        Action::Emit { scancode, up } => {
            add(&stats.remapped, 1);
            if !send_key(scancode, up) {
                add(&stats.send_failures, 1);
            }
            true
        }
        Action::Suppress => true,
    };
    if state.diagnostics {
        let elapsed = ticks().wrapping_sub(started);
        add(&stats.timed, 1);
        add(&stats.total_ticks, elapsed);
        if elapsed > stats.max_ticks.load(Relaxed) {
            stats.max_ticks.store(elapsed, Relaxed);
        }
    }
    swallow
}

fn ticks() -> u64 {
    let mut value = 0;
    // SAFETY: valid out pointer.
    unsafe { QueryPerformanceCounter(&mut value) };
    value as u64
}

fn ticks_per_second() -> f64 {
    let mut value = 0;
    // SAFETY: valid out pointer.
    unsafe { QueryPerformanceFrequency(&mut value) };
    value as f64
}
