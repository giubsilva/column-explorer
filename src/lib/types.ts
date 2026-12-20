/** One file or folder, as returned by the Rust `list_dir` command. */
export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  modified: number | null;
  created: number | null;
  hidden: boolean;
  extension: string | null;
  /** Cloud sync state, only set inside synced folders (OneDrive, SharePoint, iCloud...). */
  sync: SyncState | null;
  /** Set for an installed app in the Apps list (opened by this id, not as a file). */
  appId?: string;
}

export type SyncState = "cloud" | "pinned" | "local";

/** A sidebar entry found on this PC: a synced cloud folder, a drive or a Linux distro. */
export interface SidePlace {
  label: string;
  path: string;
  kind: "cloud" | "drive" | "network" | "removable" | "linux";
  /** Local and USB drives: size and free space in bytes. */
  total?: number;
  free?: number;
  /** Network drives: the shared folder the drive points to, such as `\\server\share`. */
  remote?: string;
}

export interface SidebarSources {
  cloud: SidePlace[];
  drives: SidePlace[];
  linux: SidePlace[];
}

/** The app and Windows versions, for Settings and bug reports. */
export interface AppInfo {
  version: string;
  windows: string;
}

/** A newer version that an update check found (#2). */
export interface UpdateInfo {
  version: string;
  /** Release notes: Markdown from the changelog. Show them as text only. */
  notes: string;
}

/** Which GitHub page "Send feedback" opens. */
export type FeedbackKind = "bug" | "idea" | "question";

export interface Place {
  label: string;
  path: string;
}

/** One column of the column view: a folder's contents plus what is selected in it. */
export interface Column {
  path: string;
  entries: Entry[];
  selected: string | null;
  error?: string;
  /** A folder still being read: holds its place so the columns don't jump. */
  loading?: boolean;
}

/** A spot in back/forward history. `base` is the folder shown in the first column. */
export interface Location {
  base: string;
  path: string;
}

export interface ShellInfo {
  id: string;
  label: string;
  kind: "powershell" | "cmd" | "linux";
}

/** Files copied or cut inside the app, waiting to be pasted. */
export interface FileClipboard {
  paths: string[];
  cut: boolean;
}

/** Colour accent a tab can be given from its right-click menu. */
export type TabColor = "blue" | "green" | "orange" | "red" | "purple" | "yellow";

/** A saved terminal preset: shell, starting folder, colour scheme and fixed name. */
export interface TermProfile {
  id: string;
  name: string;
  /** Id of a ShellInfo ("powershell", "cmd", "wsl:Ubuntu"...). */
  shell: string;
  /** Empty: start in the folder the terminal is opened from. */
  cwd: string;
  scheme: string;
  color?: TabColor;
}

export interface TerminalOpts {
  /** The profile it was opened from, if any. */
  profileId?: string;
  /** Colour scheme id (see terminalSchemes.ts); empty follows the app theme. */
  scheme?: string;
  /** Folder pane this terminal was opened from (for "Show this folder" / "cd here"). */
  linkedPane?: string;
}

/** What to show in a new pane. */
export type NewPane =
  | { kind: "explorer"; base: string; path: string }
  | ({ kind: "terminal"; shell: ShellInfo; cwd: string } & TerminalOpts)
  /** A text file in the editor tab (#4). */
  | { kind: "editor"; path: string };

/** Things the user set on a tab: a locked name, a colour, pinned. */
export interface TabLabel {
  /** A name typed by the user (or from a profile). Shell title updates are ignored while set. */
  alias?: string;
  color?: TabColor;
  pinned?: boolean;
}

export type PaneModel = NewPane & TabLabel & { id: string };

/** A row of tabs. The window has one, or two when the screen is split (top and bottom). */
export interface TabGroup {
  id: string;
  tabs: PaneModel[];
  /** Id of the tab showing in this group. */
  active: string;
}

/** One entry of the Windows right-click menu (from shell extensions such as OneDrive). */
export interface ShellMenuItem {
  label: string;
  children: ShellMenuItem[];
}

export type ViewMode = "columns" | "details";

/** One search result (see src-tauri/src/search). */
export interface SearchHit {
  path: string;
  name: string;
  isDir: boolean;
  hidden: boolean;
  /** Online-only cloud file: shown by name only, never opened or previewed by search. */
  cloud: boolean;
  /** Content search: [line number, line text] of the first match. */
  line?: [number, string];
}

export interface SearchDone {
  id: number;
  total: number;
  /** "index", "cache", "cache-updating" or "walk" for each place searched. */
  engines: string[];
  ms: number;
  stopped: boolean;
  error: string | null;
}

export interface InstantStatus {
  state: "unsupported" | "off" | "starting" | "ready" | "error";
  installed: boolean;
  outdated: boolean;
  drives: { letter: string; state: string; items: number }[];
  message: string | null;
}

/** How a file's bytes are stored. A save writes them back the same way. "ansi" opens read-only. */
export type TextEncoding = "utf8" | "utf8Bom" | "utf16Le" | "utf16Be" | "ansi";
export type LineEnding = "crlf" | "lf";

/** A text file opened by the Rust `read_text_file` command. Lines in `text` end with "\n" only. */
export interface TextFile {
  text: string;
  encoding: TextEncoding;
  lineEnding: LineEnding;
  /** The file had both CRLF and LF. A save writes `lineEnding` on every line. */
  mixedLineEndings: boolean;
  /** Size and change time when read. Send them back with the save. */
  size: number;
  modified: number | null;
  readOnly: "large" | "attribute" | "encoding" | null;
}

export interface SaveTextRequest {
  path: string;
  text: string;
  encoding: TextEncoding;
  lineEnding: LineEnding;
  /** `size` and `modified` from the last open or save. */
  size: number;
  modified: number | null;
  /** The user chose to replace changes by another program, or to create a deleted file again. */
  overwrite: boolean;
}

/** The new size and change time after a save. */
export interface SavedText {
  size: number;
  modified: number | null;
}

/** Why `read_text_file` or `save_text_file` failed. The promise rejects with this object. */
export type EditorError =
  | { kind: "cloud" | "binary" | "notFile" | "notOpened" | "readOnly" | "changed" | "missing" }
  | { kind: "tooLarge"; size: number }
  | { kind: "io"; message: string };
