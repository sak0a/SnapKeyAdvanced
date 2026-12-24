//! Finds out which application is in the foreground.

use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, HWND};
use windows_sys::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

/// Longest path Windows supports, in UTF-16 units.
const MAX_PATH_UNITS: usize = 32_768;

/// A process handle that is closed when dropped.
struct Process(HANDLE);

impl Drop for Process {
    fn drop(&mut self) {
        // SAFETY: the handle came from OpenProcess and is closed only here.
        unsafe { CloseHandle(self.0) };
    }
}

/// Lowercase executable file name of the foreground application. While Windows reports no
/// foreground window, as it can during a change, `fallback` is used. `None` if there is no
/// window or its process does not reveal its image name.
pub(super) fn foreground_exe(fallback: HWND) -> Option<String> {
    // SAFETY: no preconditions.
    let current = unsafe { GetForegroundWindow() };
    let window = if current.is_null() { fallback } else { current };
    let mut process_id = 0;
    // SAFETY: valid out pointer; the call fails for a null or destroyed window.
    unsafe { GetWindowThreadProcessId(window, &mut process_id) };
    if process_id == 0 {
        return None;
    }
    process_exe(process_id)
}

fn process_exe(process_id: u32) -> Option<String> {
    // SAFETY: no preconditions.
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process_id) };
    if handle.is_null() {
        return None;
    }
    let process = Process(handle);
    let mut path = vec![0u16; MAX_PATH_UNITS];
    let mut len = path.len() as u32;
    // SAFETY: the handle is open with the required right, and `len` is the size of `path`.
    let ok = unsafe {
        QueryFullProcessImageNameW(process.0, PROCESS_NAME_WIN32, path.as_mut_ptr(), &mut len)
    };
    if ok == 0 {
        return None;
    }
    let path = String::from_utf16_lossy(path.get(..len as usize)?);
    file_name(&path)
}

fn file_name(path: &str) -> Option<String> {
    let name = path.rsplit(['\\', '/']).next()?;
    (!name.is_empty()).then(|| name.to_lowercase())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names() {
        assert_eq!(
            file_name(r"C:\Games\My Game\GAME.exe").as_deref(),
            Some("game.exe")
        );
        assert_eq!(file_name(r"C:\Games\").as_deref(), None);
        assert_eq!(file_name("").as_deref(), None);
    }

    #[test]
    fn reads_the_name_of_a_process() {
        let own = std::env::current_exe().unwrap();
        let own = own.file_name().unwrap().to_str().unwrap().to_lowercase();
        assert_eq!(process_exe(std::process::id()), Some(own));
        // Not a process: ids are multiples of 4, and 0 is the idle process.
        assert_eq!(process_exe(0), None);
    }
}
