//! The `Scancode Map` registry value and the elevation check.

use std::mem::size_of;
use std::ptr::null_mut;

use windows_sys::core::{w, PCWSTR};
use windows_sys::Win32::Foundation::{
    CloseHandle, ERROR_ACCESS_DENIED, ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA, ERROR_SUCCESS, HANDLE,
};
use windows_sys::Win32::Security::{
    GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegGetValueW, RegOpenKeyExW, RegSetValueExW, HKEY,
    HKEY_LOCAL_MACHINE, KEY_SET_VALUE, REG_BINARY, RRF_RT_REG_BINARY,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

use crate::{decode_scancode_map, encode_scancode_map, PlatformError};

const KEY_PATH: PCWSTR = w!("SYSTEM\\CurrentControlSet\\Control\\Keyboard Layout");
const VALUE_NAME: PCWSTR = w!("Scancode Map");

fn check(operation: &'static str, code: u32) -> Result<(), PlatformError> {
    match code {
        ERROR_SUCCESS => Ok(()),
        ERROR_ACCESS_DENIED => Err(PlatformError::AccessDenied),
        code => Err(PlatformError::Os { operation, code }),
    }
}

pub(crate) fn read_system_remap() -> Result<Vec<(u16, u16)>, PlatformError> {
    let mut data = vec![0u8; 1024];
    loop {
        let mut len = data.len() as u32;
        // SAFETY: the strings are NUL-terminated, and `data` is writable for `len` bytes.
        let code = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                KEY_PATH,
                VALUE_NAME,
                RRF_RT_REG_BINARY,
                null_mut(),
                data.as_mut_ptr().cast(),
                &mut len,
            )
        };
        match code {
            ERROR_FILE_NOT_FOUND => return Ok(Vec::new()),
            // `len` is now the required size.
            ERROR_MORE_DATA => data.resize(len as usize, 0),
            code => {
                check("RegGetValueW", code)?;
                data.truncate(len as usize);
                return Ok(decode_scancode_map(&data)?);
            }
        }
    }
}

/// The key opened for writing values, closed on drop.
struct WritableKey(HKEY);

impl WritableKey {
    fn open() -> Result<Self, PlatformError> {
        let mut key: HKEY = null_mut();
        // SAFETY: the path is NUL-terminated and `key` is a valid out pointer.
        let code =
            unsafe { RegOpenKeyExW(HKEY_LOCAL_MACHINE, KEY_PATH, 0, KEY_SET_VALUE, &mut key) };
        check("RegOpenKeyExW", code)?;
        Ok(Self(key))
    }
}

impl Drop for WritableKey {
    fn drop(&mut self) {
        // SAFETY: the key was opened by `open` and is closed only here.
        unsafe { RegCloseKey(self.0) };
    }
}

pub(crate) fn write_system_remap(pairs: &[(u16, u16)]) -> Result<(), PlatformError> {
    let data = encode_scancode_map(pairs);
    let key = WritableKey::open()?;
    // SAFETY: the key is open, the name NUL-terminated, and `data` readable for its length.
    let code = unsafe {
        RegSetValueExW(
            key.0,
            VALUE_NAME,
            0,
            REG_BINARY,
            data.as_ptr(),
            data.len() as u32,
        )
    };
    check("RegSetValueExW", code)
}

pub(crate) fn clear_system_remap() -> Result<(), PlatformError> {
    let key = WritableKey::open()?;
    // SAFETY: the key is open and the name NUL-terminated.
    match unsafe { RegDeleteValueW(key.0, VALUE_NAME) } {
        ERROR_FILE_NOT_FOUND => Ok(()),
        code => check("RegDeleteValueW", code),
    }
}

pub(crate) fn is_elevated() -> bool {
    let mut token: HANDLE = null_mut();
    // SAFETY: the pseudo handle needs no closing and `token` is a valid out pointer.
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
        return false;
    }
    let mut elevation = TOKEN_ELEVATION::default();
    let mut len = 0;
    // SAFETY: `token` is open and `elevation` has exactly the size passed.
    let ok = unsafe {
        GetTokenInformation(
            token,
            TokenElevation,
            (&raw mut elevation).cast(),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut len,
        )
    };
    // SAFETY: `token` was opened above and is not used afterwards.
    unsafe { CloseHandle(token) };
    ok != 0 && elevation.TokenIsElevated != 0
}

#[cfg(test)]
mod tests {
    use super::*;

    // Only reads. Writing or clearing would change the keyboard of the machine running this.
    #[test]
    fn reading_works_without_elevation() {
        let result = read_system_remap();
        assert!(
            matches!(result, Ok(_) | Err(PlatformError::MalformedScancodeMap(_))),
            "{result:?}"
        );
    }
}
