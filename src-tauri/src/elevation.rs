//! Runs a [`Change`] in an elevated copy of this executable.
//!
//! The copy gets the change as an argument, validates it again, merges it with what is in the
//! registry at that moment, writes, and reports through its exit code. It shows no UI.

use std::ffi::OsString;

use crate::error::{AppError, Result};
use crate::system_remap::Change;

const FLAG: &str = "--elevated-system-remap";

/// Exit codes of the elevated process and the error each stands for.
const EXIT_CODES: &[(i32, &str, &str)] = &[
    (10, "invalidBindings", "The bindings were rejected"),
    (
        11,
        "accessDenied",
        "Windows did not grant administrator rights",
    ),
    (
        12,
        "malformedScancodeMap",
        "The existing Scancode Map value is damaged and was left unchanged",
    ),
    (
        13,
        "foreignEntryConflict",
        "A key is already changed system-wide by another tool",
    ),
    (14, "osError", "Windows could not write the registry value"),
];

/// The code for everything not listed.
const EXIT_OTHER: i32 = 14;

fn exit_code(result: &Result<()>) -> i32 {
    match result {
        Ok(()) => 0,
        Err(e) => EXIT_CODES
            .iter()
            .find(|(_, code, _)| *code == e.code)
            .map_or(EXIT_OTHER, |(exit, ..)| *exit),
    }
}

fn from_exit_code(exit: i32) -> Result<()> {
    if exit == 0 {
        return Ok(());
    }
    Err(EXIT_CODES
        .iter()
        .find(|(code, ..)| *code == exit)
        .map(|(_, code, message)| AppError::new(code, *message))
        .unwrap_or_else(|| {
            AppError::new(
                "elevationFailed",
                format!("The elevated process ended unexpectedly (code {exit})"),
            )
        }))
}

/// `clear`, or `apply=FFFF:TTTT,...` with four-digit hexadecimal scancodes. Contains nothing
/// that needs quoting on a command line.
fn encode(change: &Change) -> String {
    match change {
        Change::Clear => "clear".into(),
        Change::Apply(pairs) => {
            let pairs: Vec<_> = pairs
                .iter()
                .map(|(from, to)| format!("{from:04X}:{to:04X}"))
                .collect();
            format!("apply={}", pairs.join(","))
        }
    }
}

fn decode(payload: &str) -> Option<Change> {
    if payload == "clear" {
        return Some(Change::Clear);
    }
    let scancode = |hex: &str| {
        // `from_str_radix` alone would accept a sign and other lengths.
        (hex.len() == 4 && hex.bytes().all(|b| b.is_ascii_hexdigit()))
            .then(|| u16::from_str_radix(hex, 16).ok())
            .flatten()
    };
    let pairs = payload
        .strip_prefix("apply=")?
        .split(',')
        .map(|pair| {
            let (from, to) = pair.split_once(':')?;
            Some((scancode(from)?, scancode(to)?))
        })
        .collect::<Option<Vec<_>>>()?;
    Change::apply_pairs(pairs).ok()
}

/// `None` for a normal start. `Some(None)` for a helper start with unusable arguments.
fn parse_args(args: impl Iterator<Item = OsString>) -> Option<Option<Change>> {
    let args: Vec<OsString> = args.collect();
    if !args.iter().any(|a| a == FLAG) {
        return None;
    }
    Some(match args.as_slice() {
        [flag, payload] if flag == FLAG => payload.to_str().and_then(decode),
        _ => None,
    })
}

/// Acts as the elevated helper when the arguments (without the program name) ask for it, and
/// returns the exit code.
pub fn run_if_requested(args: impl Iterator<Item = OsString>) -> Option<i32> {
    let result = match parse_args(args)? {
        None => Err(AppError::new("invalidBindings", "Invalid arguments")),
        Some(_) if !snapkey_platform::is_elevated() => {
            Err(AppError::new("accessDenied", "Not elevated"))
        }
        Some(change) => change.write(),
    };
    Some(exit_code(&result))
}

/// Writes `change`, asking for elevation if needed. Blocks until the user has answered.
/// `window` is the owner of the prompt, or 0.
pub fn write(change: &Change, window: isize) -> Result<()> {
    if snapkey_platform::is_elevated() {
        return change.write();
    }
    let payload = encode(change);
    // The shell may need COM on the calling thread, so it gets a thread of its own.
    std::thread::spawn(move || run_elevated(&format!("{FLAG} {payload}"), window))
        .join()
        .unwrap_or_else(|_| Err(AppError::new("elevationFailed", "The helper thread failed")))
        .and_then(from_exit_code)
}

#[cfg(windows)]
fn run_elevated(arguments: &str, window: isize) -> Result<i32> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::core::w;
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_CANCELLED, WAIT_OBJECT_0,
    };
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, WaitForSingleObject, INFINITE,
    };
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let exe = std::env::current_exe()
        .map_err(|e| AppError::io("The executable could not be located", &e))?;
    let exe: Vec<u16> = exe.as_os_str().encode_wide().chain([0]).collect();
    let arguments: Vec<u16> = arguments.encode_utf16().chain([0]).collect();
    let failed = |operation: &str| {
        // SAFETY: no preconditions.
        match unsafe { GetLastError() } {
            ERROR_CANCELLED => AppError::new(
                "elevationCancelled",
                "Administrator approval was declined. Nothing was changed.",
            ),
            code => AppError::new(
                "elevationFailed",
                format!("{operation} failed (error {code})"),
            ),
        }
    };

    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
        hwnd: window as _,
        lpVerb: w!("runas"),
        lpFile: exe.as_ptr(),
        lpParameters: arguments.as_ptr(),
        nShow: SW_HIDE,
        ..Default::default()
    };
    // SAFETY: this thread is ours alone, and CoUninitialize is called only after a success.
    // `info` has the stated size, and its strings are NUL-terminated and outlive the call.
    let started = unsafe {
        let com = CoInitializeEx(
            std::ptr::null(),
            (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32,
        );
        let started = if ShellExecuteExW(&mut info) != 0 {
            Ok(())
        } else {
            Err(failed("ShellExecuteExW"))
        };
        if com >= 0 {
            CoUninitialize();
        }
        started
    };
    started?;
    if info.hProcess.is_null() {
        return Err(AppError::new(
            "elevationFailed",
            "The elevated process did not start",
        ));
    }
    let mut exit = 0;
    // SAFETY: SEE_MASK_NOCLOSEPROCESS gave us this handle; it is closed once, at the end.
    unsafe {
        let ok = WaitForSingleObject(info.hProcess, INFINITE) == WAIT_OBJECT_0
            && GetExitCodeProcess(info.hProcess, &mut exit) != 0;
        let result = if ok {
            Ok(exit as i32)
        } else {
            Err(failed("Waiting for the elevated process"))
        };
        CloseHandle(info.hProcess);
        result
    }
}

#[cfg(not(windows))]
fn run_elevated(_arguments: &str, _window: isize) -> Result<i32> {
    Err(snapkey_platform::PlatformError::Unsupported.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(args: &[&str]) -> Option<Option<Change>> {
        parse_args(args.iter().map(OsString::from))
    }

    #[test]
    fn changes_survive_the_command_line() {
        for change in [
            Change::Clear,
            Change::Apply(vec![(0x1E, 0x30)]),
            Change::Apply(vec![(0xE048, 0x11), (0x3A, 0xE01D), (0xE11D, 0x45)]),
        ] {
            let payload = encode(&change);
            assert!(payload
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"=:,".contains(&b)));
            assert_eq!(parse(&[FLAG, &payload]), Some(Some(change)));
        }
    }

    #[test]
    fn normal_starts_are_not_helper_starts() {
        assert_eq!(parse(&[]), None);
        assert_eq!(parse(&["clear"]), None);
        assert_eq!(parse(&["--other", "apply=001E:0030"]), None);
    }

    #[test]
    fn malformed_helper_arguments_are_rejected() {
        assert_eq!(parse(&[FLAG]), Some(None));
        assert_eq!(parse(&["clear", FLAG]), Some(None));
        assert_eq!(parse(&[FLAG, "clear", "extra"]), Some(None));
        for payload in [
            "",
            "Clear",
            "apply",
            "apply=",
            "apply=001E",
            "apply=001E:0030,",
            "apply=1E:30",
            "apply=+01E:0030",
            "apply=001E:0030:0031",
            "apply= 001E:0030",
            // Well-formed, but not something the app would ask for.
            "apply=001E:0000",
            "apply=001E:001E",
            "apply=E030:001E",
            "apply=001E:0030,001E:0031",
        ] {
            assert_eq!(parse(&[FLAG, payload]), Some(None), "{payload:?}");
        }
        let too_many = format!("apply={}", vec!["001E:0030"; 129].join(","));
        assert_eq!(parse(&[FLAG, &too_many]), Some(None));
    }

    #[test]
    fn helper_refuses_bad_arguments_before_touching_anything() {
        let args = [FLAG, "apply=FFFF:FFFF"].map(OsString::from);
        assert_eq!(run_if_requested(args.into_iter()), Some(10));
        assert_eq!(run_if_requested(std::iter::empty()), None);
    }

    #[test]
    fn exit_codes_round_trip() {
        assert_eq!(exit_code(&Ok(())), 0);
        assert_eq!(from_exit_code(0), Ok(()));
        for (exit, code, _) in EXIT_CODES {
            let error = from_exit_code(*exit).unwrap_err();
            assert_eq!(error.code, *code);
            assert_eq!(exit_code(&Err(error)), *exit);
        }
        assert_eq!(from_exit_code(1).unwrap_err().code, "elevationFailed");
        let other = Err(AppError::new("somethingElse", ""));
        assert_eq!(exit_code(&other), EXIT_OTHER);
    }
}
