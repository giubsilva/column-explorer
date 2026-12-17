//! Instant search: its state, turning it on and off, and the command-line entries that start
//! the helper.
#[cfg(windows)]
use super::helper;
use serde::Serialize;

/// Instant search state for the search panel.
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstantStatus {
    /// "unsupported", "off", "starting", "ready" or "error".
    pub state: String,
    pub installed: bool,
    /// The helper is from an older version of the app and should be reinstalled.
    pub outdated: bool,
    pub drives: Vec<DriveStatus>,
    pub message: Option<String>,
}

#[derive(Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct DriveStatus {
    pub letter: String,
    /// "building", "ready", "offline" or an error message.
    pub state: String,
    pub items: usize,
}

#[tauri::command]
pub async fn instant_search_status() -> InstantStatus {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(helper::status)
            .await
            .unwrap_or_default()
    }
    #[cfg(not(windows))]
    {
        InstantStatus {
            state: "unsupported".into(),
            ..Default::default()
        }
    }
}

/// Install and start the helper. Shows one Windows admin prompt.
#[tauri::command]
pub async fn enable_instant_search() -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(helper::enable)
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Err("Instant search needs Windows.".into())
    }
}

#[tauri::command]
pub async fn disable_instant_search() -> Result<(), String> {
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(helper::disable)
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Err("Instant search needs Windows.".into())
    }
}

/// Handle `--search-helper` and friends before the window starts. Returns true if handled.
pub fn run_cli() -> bool {
    #[cfg(windows)]
    {
        let args: Vec<String> = std::env::args().collect();
        match args.get(1).map(String::as_str) {
            Some("--search-helper") => {
                helper::serve();
                true
            }
            Some("--install-search-helper") => {
                let code = match helper::install(args.get(2).map(String::as_str).unwrap_or("")) {
                    Ok(()) => 0,
                    Err(e) => {
                        helper::write_install_error(&e);
                        1
                    }
                };
                std::process::exit(code);
            }
            Some("--uninstall-search-helper") => {
                let code = if helper::uninstall().is_ok() { 0 } else { 1 };
                std::process::exit(code);
            }
            _ => false,
        }
    }
    #[cfg(not(windows))]
    {
        false
    }
}
