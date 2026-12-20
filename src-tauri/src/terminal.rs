//! Built-in terminals: PowerShell, Command Prompt and WSL Linux shells running in
//! a pseudo-console (ConPTY on Windows). Output is streamed to the UI as
//! `term-data` events; the UI sends keystrokes back with `term_write`.

use base64::Engine;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

struct Term {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
}

#[derive(Default)]
pub struct Terminals {
    next: AtomicU32,
    map: Mutex<HashMap<u32, Term>>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ShellInfo {
    pub id: String,
    pub label: String,
    pub kind: String, // "powershell" | "cmd" | "linux"
}

#[derive(Serialize, Clone)]
struct TermData {
    id: u32,
    data: String, // base64 bytes
}

/// Shells that can run inside the app on this PC.
#[tauri::command]
pub async fn list_shells() -> Vec<ShellInfo> {
    let mut out = vec![];
    if cfg!(windows) {
        out.push(ShellInfo {
            id: "powershell".into(),
            label: "PowerShell".into(),
            kind: "powershell".into(),
        });
        out.push(ShellInfo {
            id: "cmd".into(),
            label: "Command Prompt".into(),
            kind: "cmd".into(),
        });
        for d in crate::places::linux_list() {
            out.push(ShellInfo {
                id: format!("wsl:{}", d.label),
                label: d.label.clone(),
                kind: "linux".into(),
            });
        }
    } else {
        out.push(ShellInfo {
            id: "sh".into(),
            label: "Shell".into(),
            kind: "cmd".into(),
        });
    }
    out
}

/// PowerShell prompt hook: the window title becomes "ce|I|<folder>|" at the prompt and
/// "ce|R|<command>" while a command runs, so the tab can show either and the app knows
/// when it is safe to type a cd command. It wraps (doesn't replace) the user's prompt.
const PWSH_HOOK: &str = r#"
if (-not $global:__ceHook) {
  $global:__ceHook = $true
  $global:__cePrompt = $function:prompt
  function global:prompt {
    $out = & $global:__cePrompt
    try { $Host.UI.RawUI.WindowTitle = 'ce|I|' + $executionContext.SessionState.Path.CurrentLocation.ProviderPath + '|' } catch {}
    $out
  }
  if (Get-Module PSReadLine) {
    Set-PSReadLineKeyHandler -Key Enter -ScriptBlock {
      $line = $null; $cursor = $null
      [Microsoft.PowerShell.PSConsoleReadLine]::GetBufferState([ref]$line, [ref]$cursor)
      if ($line -and -not $line.StartsWith(' ')) {
        try { $Host.UI.RawUI.WindowTitle = 'ce|R|' + ($line.Trim() -replace '\s+', ' ') } catch {}
      }
      [Microsoft.PowerShell.PSConsoleReadLine]::AcceptLine()
    }
  }
}
"#;

/// PowerShell's -EncodedCommand takes base64 of UTF-16LE text.
fn encode_ps(script: &str) -> String {
    let bytes: Vec<u8> = script.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn command_for(shell: &str, cwd: &str, integrate: bool) -> CommandBuilder {
    if let Some(distro) = shell.strip_prefix("wsl:") {
        let mut c = CommandBuilder::new("wsl.exe");
        c.args(["-d", distro, "--cd", cwd]);
        return c;
    }
    let mut c = match shell {
        "powershell" => {
            let pwsh7 = std::path::Path::new(r"C:\Program Files\PowerShell\7\pwsh.exe");
            let mut c = CommandBuilder::new(if pwsh7.exists() {
                pwsh7.to_str().unwrap()
            } else {
                "powershell.exe"
            });
            c.arg("-NoLogo");
            if integrate {
                c.args(["-NoExit", "-EncodedCommand", &encode_ps(PWSH_HOOK)]);
            }
            c
        }
        "cmd" => {
            let mut c = CommandBuilder::new("cmd.exe");
            // Same idea as PWSH_HOOK: the prompt sets the title to "ce|I|<folder>|" ($B is "|").
            // While a command runs, cmd adds " - <command>" to the title itself.
            // Left alone if the user has their own PROMPT.
            if integrate && std::env::var_os("PROMPT").is_none() {
                c.env("PROMPT", "$E]0;ce$BI$B$P$B$E\\$P$G");
            }
            c
        }
        _ => CommandBuilder::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into())),
    };
    // A UNC/WSL path can't be a Windows working directory for cmd/PowerShell.
    if !cwd.starts_with(r"\\") && std::path::Path::new(cwd).is_dir() {
        c.cwd(cwd);
    }
    c
}

#[tauri::command]
pub fn term_spawn(
    app: AppHandle,
    state: State<'_, Terminals>,
    shell: String,
    cwd: String,
    cols: u16,
    rows: u16,
    integrate: Option<bool>,
) -> Result<u32, String> {
    let pair = native_pty_system()
        .openpty(PtySize {
            rows: rows.max(2),
            cols: cols.max(10),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;
    let child = pair
        .slave
        .spawn_command(command_for(&shell, &cwd, integrate.unwrap_or(false)))
        .map_err(|e| e.to_string())?;
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
    let id = state.next.fetch_add(1, Ordering::Relaxed) + 1;
    state.map.lock().unwrap().insert(
        id,
        Term {
            master: pair.master,
            writer,
            child,
        },
    );

    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let data = base64::engine::general_purpose::STANDARD.encode(&buf[..n]);
                    let _ = app.emit("term-data", TermData { id, data });
                }
            }
        }
        let _ = app.emit("term-exit", id);
    });
    Ok(id)
}

#[tauri::command]
pub fn term_write(state: State<'_, Terminals>, id: u32, data: String) -> Result<(), String> {
    let mut map = state.map.lock().unwrap();
    let t = map.get_mut(&id).ok_or("Terminal closed.")?;
    t.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
    t.writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn term_resize(state: State<'_, Terminals>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    let map = state.map.lock().unwrap();
    let t = map.get(&id).ok_or("Terminal closed.")?;
    t.master
        .resize(PtySize {
            rows: rows.max(2),
            cols: cols.max(10),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())
}

/// How many terminals are open, in all windows. An update closes them (#2).
#[tauri::command]
pub fn term_count(state: State<'_, Terminals>) -> usize {
    state.map.lock().unwrap_or_else(|e| e.into_inner()).len()
}

#[tauri::command]
pub fn term_kill(state: State<'_, Terminals>, id: u32) {
    if let Some(mut t) = state.map.lock().unwrap().remove(&id) {
        let _ = t.child.kill();
    }
}

/// Force-stop whatever is running in a terminal (for programs that ignore Ctrl+C, such
/// as some dev servers on Windows). Ends every process started from the shell, but
/// leaves the shell itself running. Returns how many processes were stopped.
#[tauri::command]
pub fn term_stop_children(state: State<'_, Terminals>, id: u32) -> Result<u32, String> {
    let pid = {
        let map = state.map.lock().unwrap();
        let t = map.get(&id).ok_or("Terminal closed.")?;
        t.child.process_id().ok_or("Can't find the shell's process.")?
    };
    stop_descendants(pid)
}

#[cfg(windows)]
fn stop_descendants(root: u32) -> Result<u32, String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    // Parent → children, from a snapshot of every process.
    let mut pairs: Vec<(u32, u32)> = vec![];
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0).map_err(|e| e.to_string())?;
        let mut e = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut e).is_ok() {
            loop {
                pairs.push((e.th32ParentProcessID, e.th32ProcessID));
                if Process32NextW(snap, &mut e).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    // Everything below the shell (children first in the list, then theirs).
    let mut found: Vec<u32> = vec![];
    let mut frontier = vec![root];
    while let Some(p) = frontier.pop() {
        for &(parent, child) in &pairs {
            if parent == p && child != root && child != 0 && !found.contains(&child) {
                found.push(child);
                frontier.push(child);
            }
        }
    }
    let mut stopped = 0;
    for pid in found {
        // conhost.exe belongs to the pseudo-console; ending it would break the terminal.
        unsafe {
            if let Ok(h) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                if !is_conhost(pid) && TerminateProcess(h, 1).is_ok() {
                    stopped += 1;
                }
                let _ = CloseHandle(h);
            }
        }
    }
    Ok(stopped)
}

#[cfg(windows)]
fn is_conhost(pid: u32) -> bool {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    unsafe {
        let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let mut buf = [0u16; 512];
        let mut len = buf.len() as u32;
        let ok =
            QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut len).is_ok();
        let _ = CloseHandle(h);
        ok && String::from_utf16_lossy(&buf[..len as usize])
            .to_lowercase()
            .ends_with("\\conhost.exe")
    }
}

#[cfg(not(windows))]
fn stop_descendants(_root: u32) -> Result<u32, String> {
    Err("Only available on Windows.".into())
}
