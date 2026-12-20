// App-wide keys: tabs, focus, help, search, theme, hidden files, text and icon size.
// Split out of App.tsx (step 5); the app passes in what the keys need.
import type { Dispatch, SetStateAction } from "react";
import type { NewPane, PaneModel, TabGroup, TabLabel } from "../lib/types";
import type { TermInfo } from "../terminal/termTitle";
import { APPS } from "../lib/paths";
import { DEFAULT_ICON, DEFAULT_TEXT, ICON_SIZES, stepSize, TEXT_SIZES } from "../lib/sizes";
import { TUTORIAL_STEPS } from "./TutorialCard";
import { saveEditor } from "../editor/editorRegistry";

export interface AppKeyDeps {
  setTheme: Dispatch<SetStateAction<"light" | "dark">>;
  setShowHidden: Dispatch<SetStateAction<boolean>>;
  setTextSize: Dispatch<SetStateAction<number>>;
  setIconSize: Dispatch<SetStateAction<number>>;
  home: string | null;
  setShowShortcuts: Dispatch<SetStateAction<boolean>>;
  setShowSearch: Dispatch<SetStateAction<boolean>>;
  /** The tutorial step on screen, or null when the tutorial is closed. */
  tutorial: number | null;
  setTutorial: (step: number | null) => void;
  termInfo: Record<string, TermInfo>;
  /** Start typing a tab's name. */
  setRenaming: (tabId: string | null) => void;
  /** The focused tab group, and the tab on screen in it. */
  group: TabGroup | undefined;
  focusedPane: PaneModel | undefined;
  updateGroup: (id: string, fn: (g: TabGroup) => TabGroup) => void;
  openTab: (pane: NewPane & TabLabel) => unknown;
  openSplit: (fromPaneId: string, pane: NewPane & TabLabel) => void;
  requestClose: (paneId: string) => void;
  openFromSidebar: (rootPath: string, path: string, select?: string, rename?: boolean) => unknown;
  currentLocation: string | undefined;
  startTutorial: (reset?: boolean) => Promise<void>;
  focusSidebar: () => void;
  cycleFocus: (dir: 1 | -1) => void;
}

/** One key press anywhere in the window, for the app as a whole. */
export function handleAppKey(e: KeyboardEvent, d: AppKeyDeps) {
  const { setTheme, setShowHidden, setTextSize, setIconSize, home, setShowShortcuts, setShowSearch } = d;
  const { tutorial, setTutorial, termInfo, setRenaming, group, focusedPane, updateGroup, openTab } = d;
  const { openSplit, requestClose, openFromSidebar, currentLocation, startTutorial, focusSidebar, cycleFocus } = d;

  const k = e.key.toLowerCase();
  const target = e.target as HTMLElement;
  const inTerminal = !!target.closest?.(".xterm");
  // The editor tab's text is a contenteditable element, not a text box.
  const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable;
  if (e.ctrlKey && !e.shiftKey && !e.altKey && k === "s" && focusedPane?.kind === "editor") {
    e.preventDefault();
    saveEditor(focusedPane.id);
    return;
  }
  if (
    (e.ctrlKey && !e.shiftKey && k === "k" && !inTerminal) ||
    e.key === "F1" ||
    (e.key === "?" && !typing && !e.ctrlKey)
  ) {
    e.preventDefault();
    setShowShortcuts((v) => !v);
    return;
  }
  if (e.ctrlKey && e.shiftKey && k === "f" && !inTerminal) {
    e.preventDefault();
    setShowShortcuts(false);
    setShowSearch((v) => !v);
    return;
  }
  if (e.key === "F6") {
    e.preventDefault();
    return cycleFocus(e.shiftKey ? -1 : 1);
  }
  if (e.key === "F2" && e.shiftKey && !e.ctrlKey && !e.altKey) {
    // Shift+F2: rename the tab on screen (F2 alone renames files).
    e.preventDefault();
    if (group) setRenaming(group.active);
    return;
  }
  if (e.ctrlKey && !e.altKey && e.code === "Backquote" && focusedPane?.kind === "terminal") {
    // Ctrl+` from a terminal: another one in the split. Ctrl+Shift+`: in a new tab.
    e.preventDefault();
    const t = focusedPane;
    const pane = {
      kind: "terminal" as const,
      shell: t.shell,
      cwd: termInfo[t.id]?.cwd ?? t.cwd,
      scheme: t.scheme,
      linkedPane: t.linkedPane,
    };
    return e.shiftKey ? openTab(pane) : openSplit(t.id, pane);
  }
  if (e.ctrlKey && e.shiftKey && k === "a") {
    e.preventDefault();
    return openFromSidebar(APPS, APPS);
  }
  if (e.ctrlKey && e.shiftKey && k === "e") {
    e.preventDefault();
    return focusSidebar();
  }
  if (e.ctrlKey && e.shiftKey && k === "h") {
    e.preventDefault();
    return startTutorial();
  }
  if (e.ctrlKey && e.shiftKey && k === "l") {
    e.preventDefault();
    return setTheme((t) => (t === "dark" ? "light" : "dark"));
  }
  if (tutorial != null && e.altKey && (k === "n" || k === "p")) {
    e.preventDefault();
    const next = tutorial + (k === "n" ? 1 : -1);
    if (next >= TUTORIAL_STEPS) setTutorial(null);
    else setTutorial(Math.max(0, next));
    return;
  }
  if (e.ctrlKey && !e.shiftKey && !e.altKey && /^Digit[1-9]$/.test(e.code) && !inTerminal) {
    // Ctrl+1…9: go to that tab (9 is always the last one).
    e.preventDefault();
    if (!group) return;
    const n = Number(e.code.slice(5));
    const tab = n === 9 ? group.tabs[group.tabs.length - 1] : group.tabs[n - 1];
    if (tab) updateGroup(group.id, (g) => ({ ...g, active: tab.id }));
    return;
  }
  if (e.ctrlKey && k === "t") {
    e.preventDefault();
    const loc = currentLocation && focusedPane?.kind === "explorer" ? currentLocation : home;
    if (loc) openTab({ kind: "explorer", base: loc, path: loc });
  } else if (e.ctrlKey && k === "w") {
    e.preventDefault();
    if (focusedPane) requestClose(focusedPane.id);
  } else if (e.ctrlKey && e.key === "Tab") {
    e.preventDefault();
    if (!group || group.tabs.length < 2) return;
    const i = group.tabs.findIndex((t) => t.id === group.active);
    const n = group.tabs.length;
    updateGroup(group.id, (g) => ({ ...g, active: g.tabs[(i + (e.shiftKey ? n - 1 : 1)) % n].id }));
  } else if (e.ctrlKey && !e.shiftKey && k === "h" && !inTerminal) {
    e.preventDefault();
    setShowHidden((v) => !v);
  } else if (e.ctrlKey && !inTerminal && ["=", "+", "-", "_", "0", ")"].includes(e.key)) {
    // Ctrl +/-: text size. Ctrl+Shift +/-: icon size. Ctrl+0: back to normal.
    e.preventDefault();
    const code = e.code;
    const up = code === "Equal" || code === "NumpadAdd";
    const reset = code === "Digit0" || code === "Numpad0";
    if (reset) {
      setTextSize(DEFAULT_TEXT);
      setIconSize(DEFAULT_ICON);
    } else if (e.shiftKey) setIconSize((v) => stepSize(ICON_SIZES, v, up ? 1 : -1));
    else setTextSize((v) => stepSize(TEXT_SIZES, v, up ? 1 : -1));
  }
}
