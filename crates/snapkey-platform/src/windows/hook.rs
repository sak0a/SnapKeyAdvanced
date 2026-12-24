//! Session engine: a `WH_KEYBOARD_LL` hook on its own thread that answers with `SendInput`.
//!
//! Windows calls a low-level hook on the thread that installed it, while that thread waits for
//! messages. Plan updates and foreground changes arrive as messages on the same thread, so the
//! callback and a table switch can never overlap. That makes switches atomic and lets the hot
//! path use plain memory accesses: no locks and no atomic read-modify-write.
//!
//! The callback can be re-entered while `SendInput` runs, hence no borrow of the tables may be
//! alive during a call into the system.

use std::cell::{Cell, RefCell};
use std::mem::size_of;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::Relaxed};
use std::sync::{mpsc, Arc, Mutex, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;

use snapkey_core::resolver::{KeyOutput, Outputs};
use snapkey_core::AppliedPlan;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows_sys::Win32::System::Threading::{
    GetCurrentThread, GetCurrentThreadId, SetThreadInformation, SetThreadPriority,
    ThreadPowerThrottling, THREAD_POWER_THROTTLING_CURRENT_VERSION,
    THREAD_POWER_THROTTLING_EXECUTION_SPEED, THREAD_POWER_THROTTLING_STATE,
    THREAD_PRIORITY_TIME_CRITICAL,
};
use windows_sys::Win32::UI::Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetKeyboardLayout, MapVirtualKeyExW, SendInput, INPUT, INPUT_0,
    INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, KEYEVENTF_SCANCODE,
    MAPVK_VSC_TO_VK_EX, VK_PAUSE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, PeekMessageW,
    PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, EVENT_SYSTEM_FOREGROUND, HC_ACTION,
    HHOOK, KBDLLHOOKSTRUCT, LLKHF_EXTENDED, LLKHF_INJECTED, LLKHF_UP, MSG, PM_NOREMOVE,
    WH_KEYBOARD_LL, WINEVENT_OUTOFCONTEXT, WM_APP, WM_QUIT,
};

use super::foreground::foreground_exe;
use super::last_error;
use crate::engine::Listener;
use crate::remap::{decide, Action, KeyEvent, Tables, SC_PAUSE};
use crate::{EngineOptions, EngineSnapshot, ForegroundChange, PlatformError};

/// `dwExtraInfo` of events this engine emits ("SNAP").
const OWN_EVENT_MARKER: usize = 0x534E_4150;

/// `dwExtraInfo` with which tests inject events that the engine treats as physical ("TEST").
/// Exists only with the `native-tests` feature.
#[cfg(feature = "native-tests")]
pub const SYNTHETIC_SOURCE_MARKER: usize = 0x5445_5354;

/// Tells the hook thread to look into its command channel.
const WM_COMMANDS: u32 = WM_APP + 1;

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

/// The foreground application and what applies to it, for snapshots.
#[derive(Clone, Default)]
struct Foreground {
    exe: Option<String>,
    applied: AppliedPlan,
    bindings: usize,
}

/// What other threads can see of the hook thread.
#[derive(Default)]
struct Shared {
    stats: Stats,
    /// Locked briefly by both sides, never while handling a key.
    foreground: Mutex<Foreground>,
}

impl Shared {
    fn foreground(&self) -> Foreground {
        self.foreground
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    fn set_foreground(&self, new: Foreground) {
        *self
            .foreground
            .lock()
            .unwrap_or_else(PoisonError::into_inner) = new;
    }
}

struct HookState {
    tables: RefCell<Tables>,
    diagnostics: bool,
    shared: Arc<Shared>,
    listener: Arc<Listener>,
    /// A test chose the foreground application.
    #[cfg(feature = "native-tests")]
    foreground_pinned: Cell<bool>,
}

thread_local! {
    /// State for the callbacks, which get no user pointer. Null outside of the hook's lifetime.
    static STATE: Cell<*const HookState> = const { Cell::new(null()) };
}

enum Command {
    Update(Tables),
    #[cfg(feature = "native-tests")]
    PinForeground(Option<String>),
    #[cfg(feature = "native-tests")]
    UnpinForeground,
}

struct Request {
    command: Command,
    done: mpsc::Sender<()>,
}

/// A running hook thread.
pub(crate) struct Session {
    thread: Option<JoinHandle<()>>,
    thread_id: u32,
    requests: mpsc::Sender<Request>,
    shared: Arc<Shared>,
}

impl Session {
    pub(crate) fn start(
        tables: Tables,
        options: EngineOptions,
        listener: Arc<Listener>,
    ) -> Result<Self, PlatformError> {
        let guard = ActiveGuard::acquire().ok_or(PlatformError::AlreadyRunning)?;
        let shared = Arc::new(Shared::default());
        let thread_shared = Arc::clone(&shared);
        let (requests, request_queue) = mpsc::channel();
        let (ready, started) = mpsc::channel();
        let thread = std::thread::Builder::new()
            .name("snapkey-hook".into())
            .spawn(move || {
                let _guard = guard;
                let state = HookState {
                    tables: RefCell::new(Tables::pass_through()),
                    diagnostics: options.diagnostics,
                    shared: thread_shared,
                    listener,
                    #[cfg(feature = "native-tests")]
                    foreground_pinned: Cell::new(false),
                };
                hook_thread(&state, tables, &request_queue, &ready);
            })
            .map_err(|e| PlatformError::Os {
                operation: "CreateThread",
                code: e.raw_os_error().unwrap_or(0) as u32,
            })?;
        match started.recv() {
            Ok(Ok(thread_id)) => Ok(Self {
                thread: Some(thread),
                thread_id,
                requests,
                shared,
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

    pub(crate) fn update(&self, tables: Tables) -> Result<(), PlatformError> {
        self.request(Command::Update(tables))
    }

    #[cfg(feature = "native-tests")]
    pub(crate) fn set_test_foreground(&self, exe: Option<String>) -> Result<(), PlatformError> {
        self.request(Command::PinForeground(exe))
    }

    #[cfg(feature = "native-tests")]
    pub(crate) fn clear_test_foreground(&self) -> Result<(), PlatformError> {
        self.request(Command::UnpinForeground)
    }

    /// Has the hook thread execute `command` and waits for it.
    fn request(&self, command: Command) -> Result<(), PlatformError> {
        let (done, finished) = mpsc::channel();
        self.requests
            .send(Request { command, done })
            .map_err(|_| PlatformError::NotRunning)?;
        self.post(WM_COMMANDS)?;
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
        let s = &self.shared.stats;
        let timed = s.timed.load(Relaxed);
        let micros = |ticks: f64| (timed > 0).then(|| ticks * 1e6 / ticks_per_second());
        let send_failures = s.send_failures.load(Relaxed);
        let running = self.is_running();
        let foreground = running.then(|| self.shared.foreground());
        EngineSnapshot {
            running,
            active_bindings: foreground.as_ref().map_or(0, |f| f.bindings),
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
            foreground_exe: foreground.as_ref().and_then(|f| f.exe.clone()),
            applied: foreground.map(|f| f.applied),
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
        let held = self.state.tables.borrow_mut().active_mut().release_all();
        release(held, &self.state.shared.stats);
    }
}

/// Subscription to foreground changes. Windows delivers them through the thread's message loop.
struct ForegroundWatch(HWINEVENTHOOK);

impl ForegroundWatch {
    fn install() -> Result<Self, PlatformError> {
        // SAFETY: `foreground_proc` has the required signature. Out of context means that it
        // runs on this thread and is not loaded into other processes.
        let handle = unsafe {
            SetWinEventHook(
                EVENT_SYSTEM_FOREGROUND,
                EVENT_SYSTEM_FOREGROUND,
                null_mut(),
                Some(foreground_proc),
                0,
                0,
                WINEVENT_OUTOFCONTEXT,
            )
        };
        if handle.is_null() {
            return Err(last_error("SetWinEventHook"));
        }
        Ok(Self(handle))
    }
}

impl Drop for ForegroundWatch {
    fn drop(&mut self) {
        // SAFETY: the handle came from SetWinEventHook on this thread and is removed only here.
        unsafe { UnhookWinEvent(self.0) };
    }
}

unsafe extern "system" fn foreground_proc(
    _hook: HWINEVENTHOOK,
    _event: u32,
    window: HWND,
    _object: i32,
    _child: i32,
    _thread: u32,
    _time: u32,
) {
    // SAFETY: `STATE` is null or points to the state that `InstalledHook` borrows. It is
    // accessed only by this thread and only through shared references.
    let Some(state) = (unsafe { STATE.get().as_ref() }) else {
        return;
    };
    #[cfg(feature = "native-tests")]
    if state.foreground_pinned.get() {
        return;
    }
    foreground_changed(state, foreground_exe(window));
}

fn hook_thread(
    state: &HookState,
    initial: Tables,
    requests: &mpsc::Receiver<Request>,
    ready: &mpsc::Sender<Result<u32, PlatformError>>,
) {
    prioritize_current_thread();

    let mut message = MSG::default();
    // SAFETY: `message` is a valid out pointer. This creates the thread's message queue, so
    // that nothing posted after `ready` gets lost.
    unsafe { PeekMessageW(&mut message, null_mut(), 0, 0, PM_NOREMOVE) };

    // Installed without rules: until `initial` is swapped in, events just pass. Without the
    // watch, app rules could not be honored, so its failure is one of the engine.
    let installed = InstalledHook::install(state)
        .and_then(|hook| ForegroundWatch::install().map(|watch| (watch, hook)));
    let hooks = match installed {
        Ok(hooks) => hooks,
        Err(e) => {
            let _ = ready.send(Err(e));
            return;
        }
    };
    // Changes from here on are queued for the message loop.
    replace_tables(state, initial, foreground_exe(null_mut()));
    // SAFETY: no preconditions.
    let _ = ready.send(Ok(unsafe { GetCurrentThreadId() }));

    // Hook callbacks run inside GetMessageW. It returns 0 for WM_QUIT and -1 on failure.
    // SAFETY: `message` is a valid out pointer.
    while unsafe { GetMessageW(&mut message, null_mut(), 0, 0) } > 0 {
        if message.message == WM_COMMANDS {
            while let Ok(request) = requests.try_recv() {
                match request.command {
                    Command::Update(tables) => {
                        replace_tables(state, tables, state.shared.foreground().exe);
                    }
                    #[cfg(feature = "native-tests")]
                    Command::PinForeground(exe) => {
                        state.foreground_pinned.set(true);
                        foreground_changed(state, exe);
                    }
                    #[cfg(feature = "native-tests")]
                    Command::UnpinForeground => state.foreground_pinned.set(false),
                }
                let _ = request.done.send(());
            }
        }
    }
    drop(hooks);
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

/// Swaps in the tables of a new plan.
fn replace_tables(state: &HookState, mut tables: Tables, exe: Option<String>) {
    tables.select(exe.as_deref());
    let to_release = state.tables.borrow_mut().active_mut().release_all();
    state.tables.replace(tables);
    finish_switch(state, exe, to_release);
}

/// Follows a change of the foreground application. Held keys are released only if another
/// entry applies now, so switching between ordinary applications does not disturb them.
fn foreground_changed(state: &HookState, exe: Option<String>) {
    if state.shared.foreground().exe == exe {
        return;
    }
    let to_release = state.tables.borrow_mut().select(exe.as_deref());
    let applied = match to_release {
        Some(keys) => finish_switch(state, exe.clone(), keys),
        None => publish(state, exe.clone()),
    };
    state.listener.notify(ForegroundChange { exe, applied });
}

/// Completes the switch to the selected table, which has no key held yet. `to_release` are the
/// keys the previous table holds down.
fn finish_switch(state: &HookState, exe: Option<String>, to_release: Vec<u16>) -> AppliedPlan {
    // Other keys that are down keep acting as themselves until released.
    let candidates = state.tables.borrow().active().tracked_keys();
    for scancode in candidates {
        if !to_release.contains(&scancode) && is_key_down(scancode) {
            let mut tables = state.tables.borrow_mut();
            tables.active_mut().exempt_until_release(scancode);
        }
    }
    let applied = publish(state, exe);
    release(to_release, &state.shared.stats);
    applied
}

/// Makes the selected table visible to other threads and returns what it was built for.
fn publish(state: &HookState, exe: Option<String>) -> AppliedPlan {
    let foreground = {
        let tables = state.tables.borrow();
        let table = tables.active();
        Foreground {
            exe,
            applied: table.applied.clone(),
            bindings: table.bindings,
        }
    };
    let applied = foreground.applied.clone();
    state.shared.set_foreground(foreground);
    applied
}

fn release(keys: Vec<u16>, stats: &Stats) {
    for scancode in keys {
        let up = KeyOutput {
            scancode,
            down: false,
        };
        send_keys(&[up], stats);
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

/// Emits up to [`Outputs::CAPACITY`] key events in one call, so that nothing gets between
/// them. They carry the OS's injected flag like any `SendInput` event.
#[inline(always)]
fn send_keys(keys: &[KeyOutput], stats: &Stats) {
    let mut inputs = [INPUT::default(); Outputs::CAPACITY];
    let count = keys.len().min(inputs.len());
    for (input, key) in inputs.iter_mut().zip(keys) {
        *input = key_input(*key);
    }
    // SAFETY: the first `count` elements exist and are initialized, and the size is theirs.
    let sent = unsafe { SendInput(count as u32, inputs.as_ptr(), size_of::<INPUT>() as i32) };
    if sent != count as u32 {
        add(&stats.send_failures, u64::from(count as u32 - sent));
    }
}

#[inline(always)]
fn key_input(key: KeyOutput) -> INPUT {
    let scancode = key.scancode;
    let up_flag = if key.down { 0 } else { KEYEVENTF_KEYUP };
    let (vk, scan, flags) = if scancode == SC_PAUSE {
        // KEYEVENTF_SCANCODE cannot express the E1 prefix.
        (VK_PAUSE, 0x45, up_flag)
    } else if scancode & 0xFF00 != 0 {
        let flags = KEYEVENTF_SCANCODE | KEYEVENTF_EXTENDEDKEY | up_flag;
        (0, scancode & 0xFF, flags)
    } else {
        (0, scancode, KEYEVENTF_SCANCODE | up_flag)
    };
    INPUT {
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
    }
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

/// The hot path. For a key without a rule it does a few compares, one table read and one counter
/// update before passing the event on. Keys with a rule run through the resolver, and those that
/// have to change cost one `SendInput` more. In a blocked application nothing is looked at.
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
    let stats = &state.shared.stats;
    // LLKHF_UP covers WM_KEYUP and WM_SYSKEYUP alike.
    let event = KeyEvent {
        vk: info.vkCode,
        scan: info.scanCode,
        extended: info.flags & LLKHF_EXTENDED != 0,
        up: info.flags & LLKHF_UP != 0,
    };
    // The borrow ends with this block, before anything is sent.
    let action = {
        let mut tables = state.tables.borrow_mut();
        let table = tables.active_mut();
        if table.is_blocked() {
            return false;
        }
        decide(table, event)
    };
    add(&stats.seen, 1);
    let swallow = match action {
        Action::PassThrough => false,
        Action::Replace(outputs) => {
            add(&stats.remapped, 1);
            if !outputs.is_empty() {
                send_keys(&outputs, stats);
            }
            true
        }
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
