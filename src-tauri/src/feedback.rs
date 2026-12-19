//! "Send feedback" (#6): the app and Windows versions, and the GitHub pages where users
//! report a problem, suggest an idea or ask a question.
//!
//! The app only opens the page in the browser. It sends nothing by itself: the user sees
//! the filled-in form and decides to post it. The address is built here from a fixed
//! base, so the UI cannot open any other web page.

use serde::Serialize;

const REPO: &str = "https://github.com/giubsilva/column-explorer";

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    /// The app version, such as "0.4.0".
    pub version: String,
    /// The Windows version, such as "Windows 11 25H2 (build 26100.2605)".
    pub windows: String,
}

/// The app and Windows versions, shown in Settings and filled in on a bug report.
#[tauri::command]
pub async fn app_info(app: tauri::AppHandle) -> AppInfo {
    info(&app)
}

/// Open a feedback page in the browser. `kind` is "bug", "idea" or "question".
#[tauri::command]
pub async fn open_feedback(app: tauri::AppHandle, kind: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = feedback_url(&kind, &info(&app))?;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| format!("Couldn't open the browser: {e}"))
}

fn info(app: &tauri::AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        windows: windows_version(),
    }
}

/// The page for each kind of feedback. A bug report gets the versions filled in.
fn feedback_url(kind: &str, info: &AppInfo) -> Result<String, String> {
    match kind {
        "bug" => Ok(format!(
            "{REPO}/issues/new?template=bug_report.yml&version={}&windows={}",
            encode(&info.version),
            encode(&info.windows)
        )),
        "idea" => Ok(format!("{REPO}/issues/new?template=feature_request.yml")),
        "question" => Ok(format!("{REPO}/discussions/new?category=q-a")),
        _ => Err("Unknown kind of feedback.".into()),
    }
}

/// Percent-encode a value for a URL query: only unreserved characters stay as they are.
fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

/// A readable Windows name. Windows 11 still says "Windows 10" in the registry, so the
/// build number decides: 22000 and later is Windows 11.
fn windows_name(build: u32, ubr: Option<u32>, display: &str) -> String {
    if build == 0 {
        return "Windows".into();
    }
    let name = if build >= 22000 { "Windows 11" } else { "Windows 10" };
    let release = if display.is_empty() {
        String::new()
    } else {
        format!(" {display}")
    };
    let build = match ubr {
        Some(u) => format!("{build}.{u}"),
        None => build.to_string(),
    };
    format!("{name}{release} (build {build})")
}

#[cfg(windows)]
fn windows_version() -> String {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;
    let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
    else {
        return windows_name(0, None, "");
    };
    let build = key
        .get_value::<String, _>("CurrentBuild")
        .ok()
        .and_then(|b| b.parse().ok())
        .unwrap_or(0);
    let ubr = key.get_value::<u32, _>("UBR").ok();
    let display = key.get_value::<String, _>("DisplayVersion").unwrap_or_default();
    windows_name(build, ubr, display.trim())
}

#[cfg(not(windows))]
fn windows_version() -> String {
    std::env::consts::OS.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> AppInfo {
        AppInfo {
            version: "0.4.0".into(),
            windows: "Windows 11 25H2 (build 26100.2605)".into(),
        }
    }

    #[test]
    fn bug_report_has_the_versions_filled_in() {
        assert_eq!(
            feedback_url("bug", &sample()).unwrap(),
            "https://github.com/giubsilva/column-explorer/issues/new?template=bug_report.yml\
             &version=0.4.0&windows=Windows%2011%2025H2%20%28build%2026100.2605%29"
        );
    }

    #[test]
    fn idea_and_question_open_their_pages() {
        assert!(feedback_url("idea", &sample())
            .unwrap()
            .ends_with("template=feature_request.yml"));
        assert!(feedback_url("question", &sample())
            .unwrap()
            .ends_with("/discussions/new?category=q-a"));
    }

    #[test]
    fn unknown_kinds_are_refused() {
        for bad in ["", "Bug", "https://example.com", "bug&x=1"] {
            assert!(feedback_url(bad, &sample()).is_err(), "{bad}");
        }
    }

    #[test]
    fn encode_keeps_only_safe_characters() {
        assert_eq!(encode("a-Z_0.9~"), "a-Z_0.9~");
        assert_eq!(encode("a b&c=d#e/f?"), "a%20b%26c%3Dd%23e%2Ff%3F");
        assert_eq!(encode("é"), "%C3%A9");
    }

    #[test]
    fn windows_name_uses_the_build_number() {
        assert_eq!(
            windows_name(26100, Some(2605), "24H2"),
            "Windows 11 24H2 (build 26100.2605)"
        );
        assert_eq!(windows_name(22000, None, ""), "Windows 11 (build 22000)");
        assert_eq!(
            windows_name(19045, Some(5247), "22H2"),
            "Windows 10 22H2 (build 19045.5247)"
        );
        assert_eq!(windows_name(0, None, ""), "Windows");
    }
}
