import type { FileClipboard, NewPane, ShellInfo, TabLabel, TermProfile } from "./types";

/** App-wide state and actions that every explorer pane uses. */
export interface Shared {
  showHidden: boolean;
  /** Bumped when files may have changed on disk; panes and the tree reload. */
  refreshKey: number;
  clipboard: FileClipboard | null;
  setClipboard: (c: FileClipboard | null) => void;
  shells: ShellInfo[];
  toast: (msg: string) => void;
  pin: (path: string) => void;
  bumpRefresh: () => void;
  openTab: (pane: NewPane & TabLabel) => void;
  /** Open a pane below the given pane (or replace the bottom pane if already split). */
  openSplit: (fromPaneId: string, pane: NewPane & TabLabel) => void;
  /** Saved terminal presets (Settings). */
  profiles: TermProfile[];
  /** Open a profile's terminal; `cwd` is used when the profile has no starting folder. */
  openProfile: (profile: TermProfile, cwd: string, fromPaneId: string, split: boolean) => void;
  closePane: (paneId: string) => void;
  /** Open a text file in an editor tab, or show its tab if it is open (#4). */
  openEditor: (path: string) => void;
  /** Settings: double-click opens .txt, .md, .json and .log files in an editor tab. */
  openTextInTab: boolean;
  /** Text size in px, and file icon size in px (View menu, Ctrl+= / Ctrl+-, Ctrl+wheel). */
  textSize: number;
  iconSize: number;
  setTextSize: (px: number) => void;
  setIconSize: (px: number) => void;
}
