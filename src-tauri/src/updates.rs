//! Update notices (#2, decision 0012): ask GitHub if a newer version is out, then
//! download, check and install it when the user chooses.
//!
//! The UI never gets the download address or the file. Rust keeps the update that the
//! last check found. The plugin checks its signature against the public key in
//! `tauri.conf.json` before the installer runs. A check sends one web request to GitHub:
//! no data about the user or the PC.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// The release page of one version. Only the version is added, after `release_url` checks it.
const RELEASES: &str = "https://github.com/giubsilva/column-explorer/releases/tag/v";

/// A file in the app's data folder. When it is there at start, the window shows even if
/// the app was started with --background. See `take_show_marker`.
const SHOW_MARKER: &str = "show-after-update";

type Cancel = Box<dyn Fn() + Send>;

/// The update the last check found, and a way to stop its download.
#[derive(Default)]
pub struct Updates {
    found: Mutex<Option<Update>>,
    cancel: Mutex<Option<Cancel>>,
}

/// What the UI shows about a newer version.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    /// The new version, such as "0.6.0".
    pub version: String,
    /// The release notes, as plain text (Markdown from the changelog).
    pub notes: String,
}

/// Download progress, sent as the "update-progress" event.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// Ask GitHub for the newest version. `None`: this version is the newest.
#[tauri::command]
pub async fn update_check(app: AppHandle, state: State<'_, Updates>) -> Result<Option<UpdateInfo>, String> {
    let updater = app.updater().map_err(|e| describe(&e))?;
    let found = match updater.check().await {
        Ok(found) => found,
        // No release has update files yet (0.5.0 and earlier): nothing to offer.
        Err(Error::ReleaseNotFound) => None,
        Err(e) => return Err(describe(&e)),
    };
    let info = found.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        notes: u.body.clone().unwrap_or_default(),
    });
    *state.found.lock().unwrap_or_else(|e| e.into_inner()) = found;
    Ok(info)
}

/// Download the update that the last check found, check its signature, then run the
/// installer. On success the app closes, and the installer starts it again.
#[tauri::command]
pub async fn update_install(app: AppHandle, state: State<'_, Updates>) -> Result<(), String> {
    let update = state
        .found
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
        .ok_or("No update was found. Check for updates again.")?;

    let events = app.clone();
    let download = update.clone();
    let task = tauri::async_runtime::spawn(async move {
        let mut downloaded = 0u64;
        download
            .download(
                |chunk, total| {
                    downloaded += chunk as u64;
                    let _ = events.emit("update-progress", Progress { downloaded, total });
                },
                || {},
            )
            .await
    });
    let stop = task.inner().abort_handle();
    *state.cancel.lock().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(move || stop.abort()));
    let result = task.await;
    // From here on the download cannot be stopped.
    state.cancel.lock().unwrap_or_else(|e| e.into_inner()).take();
    let bytes = match result {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(e)) => return Err(describe(&e)),
        Err(_) => return Err("cancelled".into()),
    };

    if cfg!(debug_assertions) {
        return Err("Downloaded and checked. A development build doesn't install updates.".into());
    }
    let marker = marker_path(&app);
    if let Some(m) = &marker {
        let _ = std::fs::write(m, b"");
    }
    // On Windows this runs the installer and ends the app. It returns only on an error.
    let error = update.install(bytes).map_err(|e| describe(&e));
    if let Some(m) = &marker {
        let _ = std::fs::remove_file(m);
    }
    error
}

/// Stop a download that is in progress. Nothing was installed.
#[tauri::command]
pub fn update_cancel(state: State<'_, Updates>) {
    if let Some(stop) = state.cancel.lock().unwrap_or_else(|e| e.into_inner()).take() {
        stop();
    }
}

/// Open the release page of `version` in the browser.
#[tauri::command]
pub async fn open_release_notes(app: AppHandle, version: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = release_url(&version)?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Couldn't open the browser: {e}"))
}

/// True once, at the first start after an update: then the window shows, even if the
/// app was started with --background. The updater starts the app again with the same
/// arguments, and the user was looking at the window when they chose Install.
pub fn take_show_marker(app: &AppHandle) -> bool {
    marker_path(app).is_some_and(|m| std::fs::remove_file(m).is_ok())
}

fn marker_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join(SHOW_MARKER))
}

/// The release page address. Only a version such as "0.6.0" is accepted, so the UI
/// cannot open any other page.
fn release_url(version: &str) -> Result<String, String> {
    let parts: Vec<&str> = version.split('.').collect();
    let valid = parts.len() == 3
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()));
    if valid {
        Ok(format!("{RELEASES}{version}"))
    } else {
        Err("Not a version number.".into())
    }
}

/// A message the user can act on.
fn describe(e: &Error) -> String {
    match e {
        Error::Reqwest(_) | Error::Network(_) => "Couldn't reach GitHub. Check the internet connection.".into(),
        Error::Minisign(_) | Error::Base64(_) | Error::SignatureUtf8(_) => {
            "The download doesn't have a valid signature, so it wasn't installed.".into()
        }
        other => other.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn release_url_takes_only_a_version_number() {
        assert_eq!(
            release_url("0.6.0").unwrap(),
            "https://github.com/giubsilva/column-explorer/releases/tag/v0.6.0"
        );
        assert!(release_url("10.20.300").is_ok());
        for bad in [
            "",
            "0.6",
            "0.6.0.1",
            "v0.6.0",
            "0.6.0-beta",
            "0..0",
            "0.6.0/../../x",
            "0.6.0?x=1",
            "123456.0.0",
        ] {
            assert!(release_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn errors_get_plain_messages() {
        assert!(describe(&Error::Network("timeout".into())).starts_with("Couldn't reach GitHub"));
        assert!(describe(&Error::SignatureUtf8("x".into())).contains("signature"));
        assert_eq!(
            describe(&Error::EmptyEndpoints),
            "Updater does not have any endpoints set."
        );
    }
}
