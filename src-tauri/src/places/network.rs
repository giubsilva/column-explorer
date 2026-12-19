//! Names of mapped network drives, as Windows Explorer shows them (#5).
//!
//! Everything here asks only this PC: the drive list Windows keeps and the registry.
//! It never asks the server, so an offline drive cannot hang the sidebar.

use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
use winreg::RegKey;

/// Where Explorer keeps the name a user gave a network folder.
const MOUNT_POINTS: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\MountPoints2";
const LABEL_VALUE: &str = "_LabelFromReg";

/// The `MountPoints2` key name of a network folder: `\\server\share` → `##server#share`.
fn mount_key(unc: &str) -> String {
    unc.trim_end_matches('\\').replace('\\', "#")
}

/// Explorer's name for a network drive with no name given: `\\server\share` → `share (\\server)`.
fn default_name(unc: &str) -> Option<String> {
    let (parent, last) = unc.trim_end_matches('\\').rsplit_once('\\')?;
    let host = parent.strip_prefix(r"\\")?;
    if host.is_empty() || last.is_empty() {
        return None;
    }
    Some(format!("{last} ({parent})"))
}

/// The name the user gave the folder in Explorer, if any.
fn given_name(unc: &str) -> Option<String> {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(format!(r"{MOUNT_POINTS}\{}", mount_key(unc)))
        .and_then(|k| k.get_value::<String, _>(LABEL_VALUE))
        .ok()
        .filter(|s| !s.trim().is_empty())
}

/// The name to show for a network drive: the one the user gave it, else Explorer's default.
pub fn name(unc: &str) -> Option<String> {
    given_name(unc).or_else(|| default_name(unc))
}

/// The shared folder a network drive points to, such as `\\server\share`.
/// Also works for a remembered drive that is not connected now.
pub fn remote_path(letter: char) -> Option<String> {
    use windows_sys::Win32::Foundation::{ERROR_CONNECTION_UNAVAIL, ERROR_MORE_DATA, NO_ERROR};
    use windows_sys::Win32::NetworkManagement::WNet::WNetGetConnectionW;

    let local: Vec<u16> = format!("{letter}:").encode_utf16().chain(std::iter::once(0)).collect();
    let mut buf = vec![0u16; 260];
    for _ in 0..2 {
        let mut len = buf.len() as u32;
        // SAFETY: `local` is a NUL-terminated UTF-16 string, `buf` has `len` writable u16s,
        // and `len` is a valid u32; all three live for the call.
        let rc = unsafe { WNetGetConnectionW(local.as_ptr(), buf.as_mut_ptr(), &mut len) };
        match rc {
            // ERROR_CONNECTION_UNAVAIL: a remembered drive that is offline. Windows still gives its path.
            NO_ERROR | ERROR_CONNECTION_UNAVAIL => {
                let n = buf.iter().position(|&c| c == 0).unwrap_or(0);
                if n > 0 {
                    return Some(String::from_utf16_lossy(&buf[..n]));
                }
                break;
            }
            ERROR_MORE_DATA => buf.resize(len as usize, 0),
            _ => break,
        }
    }
    // Windows also keeps remembered drives here, in case the network provider gave no path.
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(format!(r"Network\{letter}"))
        .and_then(|k| k.get_value::<String, _>("RemotePath"))
        .ok()
        .filter(|s| s.starts_with(r"\\"))
}

/// Rename a network drive as Explorer does: keep the name in the registry on this PC.
/// An empty name goes back to Explorer's default name.
pub fn set_name(letter: char, label: &str) -> Result<(), String> {
    let unc = remote_path(letter).ok_or("Windows doesn't know which shared folder this drive points to.")?;
    let path = format!(r"{MOUNT_POINTS}\{}", mount_key(&unc));
    let fail = |e: std::io::Error| format!("Couldn't rename the drive: {e}");
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if label.is_empty() {
        return match hkcu
            .open_subkey_with_flags(&path, KEY_SET_VALUE)
            .and_then(|k| k.delete_value(LABEL_VALUE))
        {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(fail(e)),
            _ => Ok(()),
        };
    }
    crate::fs_commands::check_name(label)?;
    let (key, _) = hkcu.create_subkey(&path).map_err(fail)?;
    key.set_value(LABEL_VALUE, &label).map_err(fail)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mount_key_matches_explorer() {
        assert_eq!(mount_key(r"\\nas\photos"), "##nas#photos");
        assert_eq!(mount_key(r"\\nas\photos\"), "##nas#photos");
        assert_eq!(mount_key(r"\\corp.example\dfs\team"), "##corp.example#dfs#team");
    }

    #[test]
    fn default_name_matches_explorer() {
        assert_eq!(default_name(r"\\nas\photos").as_deref(), Some(r"photos (\\nas)"));
        assert_eq!(default_name(r"\\NAS\Photos\").as_deref(), Some(r"Photos (\\NAS)"));
        assert_eq!(
            default_name(r"\\corp.example\dfs\team").as_deref(),
            Some(r"team (\\corp.example\dfs)")
        );
    }

    #[test]
    fn default_name_refuses_paths_that_are_not_shares() {
        assert_eq!(default_name(r"\\nas"), None);
        assert_eq!(default_name(r"\\"), None);
        assert_eq!(default_name(r"C:\photos"), None);
        assert_eq!(default_name(""), None);
    }

    #[test]
    fn name_falls_back_to_explorer_default() {
        // A made-up host that has no MountPoints2 entry on any PC.
        let unc = r"\\column-explorer-test-host\share";
        assert_eq!(name(unc).as_deref(), Some(r"share (\\column-explorer-test-host)"));
    }
}
