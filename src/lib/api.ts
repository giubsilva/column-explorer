import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import type {
  AppInfo,
  Entry,
  FeedbackKind,
  InstantStatus,
  Place,
  SavedText,
  SaveTextRequest,
  ShellInfo,
  ShellMenuItem,
  SidebarSources,
  TextFile,
  UpdateInfo,
} from "./types";

export type SearchKind = "folder" | "drive" | "all";
export type SearchOnly = "all" | "folders" | "files";

// Thin typed wrappers around the Rust commands in src-tauri/src/fs_commands.rs.
export const api = {
  listDir: (path: string, showHidden: boolean) => invoke<Entry[]>("list_dir", { path, showHidden }),
  sidebarSources: () => invoke<SidebarSources>("sidebar_sources"),
  setDriveLabel: (root: string, label: string) => invoke<void>("set_drive_label", { root, label }),
  appInfo: () => invoke<AppInfo>("app_info"),
  /** Opens a GitHub page in the browser. The app sends nothing by itself. */
  openFeedback: (kind: FeedbackKind) => invoke<void>("open_feedback", { kind }),
  /** The folders a pane has open, watched for changes made outside the app ([] when it closes). */
  watchFolders: (pane: string, paths: string[]) => invoke<void>("watch_folders", { pane, paths }),
  quickAccess: () => invoke<Place[]>("quick_access"),
  fileInfo: (path: string) => invoke<Entry>("file_info", { path }),
  readTextPreview: (path: string, maxBytes = 8192) => invoke<string | null>("read_text_preview", { path, maxBytes }),
  /** Editor tab (src-tauri/src/editor.rs). Both reject with an `EditorError`. */
  readTextFile: (path: string, allowDownload = false) => invoke<TextFile>("read_text_file", { path, allowDownload }),
  saveTextFile: (request: SaveTextRequest) => invoke<SavedText>("save_text_file", { request }),
  /** This window has unsaved text: closing it or quitting asks first (src-tauri/src/unsaved.rs). */
  setUnsaved: (unsaved: boolean) => invoke<void>("set_unsaved", { unsaved }),
  /** The answer to "close-asked": false when the user chose Cancel. */
  closeAnswered: (proceed: boolean) => invoke<void>("close_answered", { proceed }),
  createFolder: (parent: string, name = "New folder") => invoke<string>("create_folder", { parent, name }),
  renamePath: (path: string, newName: string) => invoke<string>("rename_path", { path, newName }),
  deleteToTrash: (paths: string[]) => invoke<void>("delete_to_trash", { paths }),
  /** For good, without the Recycle Bin. Ask the user first. */
  deletePermanently: (paths: string[]) => invoke<void>("delete_permanently", { paths }),
  pasteItems: (paths: string[], dest: string, cut: boolean) => invoke<string[]>("paste_items", { paths, dest, cut }),
  createFile: (parent: string, name = "New Text Document.txt") => invoke<string>("create_file", { parent, name }),
  compressToZip: (paths: string[]) => invoke<string>("compress_to_zip", { paths }),
  setKeepOnDevice: (path: string, keep: boolean) => invoke<void>("set_keep_on_device", { path, keep }),
  openWith: (path: string) => invoke<void>("open_with", { path }),
  showProperties: (path: string) => invoke<void>("show_properties", { path }),
  openNewWindow: (path: string) => invoke<void>("open_new_window", { path }),
  initialPath: () => invoke<string | null>("initial_path"),
  /** Cold-start time in ms once the first folder is drawn (null when started hidden at sign-in). */
  startupDone: () => invoke<number | null>("startup_done"),
  /** Time in ms from a request to show the hidden window to it being drawn (null if none). */
  shownDone: () => invoke<number | null>("shown_done"),
  memoryUse: () => invoke<{ bytes: number; processes: number }>("memory_use"),
  /** "Keep ready in the background": start hidden at sign-in, tray icon, close hides. */
  setKeepReady: (on: boolean) => invoke<void>("set_keep_ready", { on }),
  openWindowsTerminal: (cwd: string) => invoke<void>("open_windows_terminal", { cwd }),
  shellMenuItems: (path: string) => invoke<ShellMenuItem[]>("shell_menu_items", { path }),
  shellMenuInvoke: (path: string, labels: string[]) => invoke<void>("shell_menu_invoke", { path, labels }),
  shellMenuShow: (path: string) => invoke<void>("shell_menu_show", { path }),
  thumbnail: (path: string, size: number, cacheOnly: boolean) =>
    invoke<string>("shell_thumbnail", { path, size, cacheOnly }),
  shellIcon: (path: string, size: number) => invoke<string>("shell_icon", { path, size }),
  listApps: () => invoke<{ name: string; id: string }[]>("list_apps"),
  launchApp: (id: string) => invoke<void>("launch_app", { id }),
  uninstallPlan: (id: string, name: string) =>
    invoke<{ kind: "store" | "program" | "settings"; target: string }>("uninstall_plan", { id, name }),
  uninstallApp: (id: string, name: string) => invoke<"removed" | "started" | "settings">("uninstall_app", { id, name }),
  appIcon: (id: string, size: number) => invoke<string>("app_icon", { id, size }),
  tutorialFolder: (reset: boolean) => invoke<string>("tutorial_folder", { reset }),
  /** Ask GitHub for a newer version (#2). `null`: this version is the newest. */
  updateCheck: () => invoke<UpdateInfo | null>("update_check"),
  /** Download, check and install the update the last check found. On success the app closes. */
  updateInstall: () => invoke<void>("update_install"),
  updateCancel: () => invoke<void>("update_cancel"),
  openReleaseNotes: (version: string) => invoke<void>("open_release_notes", { version }),
  /** Open terminals in all windows: an update closes them. */
  termCount: () => invoke<number>("term_count"),
  listShells: () => invoke<ShellInfo[]>("list_shells"),
  termSpawn: (shell: string, cwd: string, cols: number, rows: number, integrate: boolean) =>
    invoke<number>("term_spawn", { shell, cwd, cols, rows, integrate }),
  termWrite: (id: number, data: string) => invoke<void>("term_write", { id, data }),
  termStopChildren: (id: number) => invoke<number>("term_stop_children", { id }),
  termResize: (id: number, cols: number, rows: number) => invoke<void>("term_resize", { id, cols, rows }),
  termKill: (id: number) => invoke<void>("term_kill", { id }),
  /** `exts`: file types wanted (extensions without the dot); empty for any type. */
  searchStart: (
    id: number,
    query: string,
    scope: string,
    kind: SearchKind,
    only: SearchOnly,
    exts: string[],
    contents: boolean,
    showHidden: boolean,
  ) => invoke<void>("search_start", { id, query, scope, kind, only, exts, contents, showHidden }),
  searchCancel: (id: number) => invoke<void>("search_cancel", { id }),
  instantSearchStatus: () => invoke<InstantStatus>("instant_search_status"),
  enableInstantSearch: () => invoke<void>("enable_instant_search"),
  disableInstantSearch: () => invoke<void>("disable_instant_search"),
  hotkeyStatus: () => invoke<boolean>("hotkey_status"),
  setHotkey: (enabled: boolean) => invoke<void>("set_hotkey", { enabled }),
  open: (path: string) => openPath(path),
  revealInExplorer: (path: string) => revealItemInDir(path),
  fileUrl: (path: string) => convertFileSrc(path),
};

export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}
