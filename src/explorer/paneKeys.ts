// The file pane's keyboard: navigation, selection, type to filter and file shortcuts.
// Split out of ExplorerPane.tsx (step 5); the pane passes in what the keys need.
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Column, Entry, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { isApps } from "../lib/paths";
import { focusActiveList } from "../lib/focus";
import { GALLERY_MAX, GALLERY_MIN } from "./Gallery";
import type { Mods } from "./ColumnView";
import type { FileActions } from "./fileActions";
import type { Menu, PaneMenus } from "./paneMenus";

export interface PaneKeyDeps {
  /** This pane has the keyboard (its tab is showing and it's the focused pane). */
  active: boolean;
  paneId: string;
  shared: Shared;
  root: RefObject<HTMLDivElement | null>;
  menu: Menu | null;
  renaming: string | null;
  setRenaming: (path: string | null) => void;
  columns: Column[];
  setColumns: Dispatch<SetStateAction<Column[]>>;
  activeCol: number;
  setActiveCol: Dispatch<SetStateAction<number>>;
  lastIdx: number;
  current: string;
  base: string;
  view: ViewMode;
  setView: (v: ViewMode) => void;
  filter: string;
  setFilter: (text: string) => void;
  filterCol: number;
  changeFilter: (text: string) => void;
  gallery: boolean;
  setGallery: Dispatch<SetStateAction<boolean>>;
  setGalleryPx: Dispatch<SetStateAction<number>>;
  setPreviewContents: Dispatch<SetStateAction<boolean>>;
  marked: string[];
  setMarked: (paths: string[]) => void;
  visible: (col: number) => Entry[];
  navList: (col: number) => Entry[];
  selectedEntry: (col: number) => Entry | null;
  selection: (col: number) => Entry[];
  select: (col: number, entry: Entry) => Promise<void>;
  selectOnly: (entry: Entry) => void;
  pick: (col: number, entry: Entry, mods: Mods) => void | Promise<void>;
  selectAll: (col: number) => void;
  enterFolder: (col: number, entry: Entry) => Promise<void>;
  openResult: (col: number, target: Entry) => Promise<void>;
  goUp: () => void;
  goHistory: (delta: number) => void;
  reload: () => Promise<void>;
  actions: FileActions;
  menus: PaneMenus;
}

/** One key press anywhere in the window, for this pane. */
export function handlePaneKey(e: KeyboardEvent, d: PaneKeyDeps) {
  const { active, paneId, shared, root, menu, renaming, setRenaming, columns, setColumns, activeCol } = d;
  const { setActiveCol, lastIdx, current, base, view, setView, filter, setFilter, filterCol, changeFilter } = d;
  const { gallery, setGallery, setGalleryPx, setPreviewContents, marked, setMarked, visible, navList } = d;
  const { selectedEntry, selection, select, selectOnly, pick, selectAll, enterFolder, openResult } = d;
  const { goUp, goHistory, reload } = d;
  const { openEntry, newFolder, trash, deletePermanently, copyPath, setClip, paste, properties, refreshApps } =
    d.actions;
  const { terminalItems, sortItems, viewItems, menuBelow, keyboardMenu } = d.menus;

  if (!active) return;
  const target = e.target as HTMLElement;
  // The sidebar, menus and pop-up panels handle their own keys.
  if (target.closest?.(".sidebar, .context-menu, .modal, .tutorial-card")) return;
  // Focus fell to the page (a panel closed): give it back to the list, so screen readers follow.
  if (target === document.body) focusActiveList(root.current ?? document);
  const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
  const k = e.key.toLowerCase();
  if (e.altKey && e.key === "ArrowLeft") return goHistory(-1);
  if (e.altKey && e.key === "ArrowRight") return goHistory(1);
  if (e.altKey && e.key === "ArrowUp") return goUp();
  if (e.ctrlKey && !e.shiftKey && k === "l") {
    e.preventDefault();
    root.current?.querySelector<HTMLInputElement>(".path-input")?.select();
    return;
  }
  if (e.ctrlKey && !e.shiftKey && k === "f") {
    e.preventDefault();
    root.current?.querySelector<HTMLInputElement>(".filter-input")?.focus();
    return;
  }
  if (typing || menu || renaming) return;

  if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
    e.preventDefault();
    return keyboardMenu();
  }
  if (e.altKey && k === "s") {
    // Alt+S: Sort menu.
    e.preventDefault();
    return menuBelow(root.current?.querySelector('.tool-btn[title="Sort"]'), sortItems());
  }
  if (e.altKey && (k === "v" || k === "t")) {
    // Alt+V: View menu. Alt+T: terminal menu.
    e.preventDefault();
    const btn = root.current?.querySelector(
      k === "v" ? '.tool-btn[title="Change view"]' : '.tool-btn[title="Open a terminal here"]',
    );
    return menuBelow(btn, k === "v" ? viewItems() : terminalItems(current));
  }
  if (e.ctrlKey && e.shiftKey && (e.code === "Digit1" || e.code === "Digit2")) {
    e.preventDefault();
    return setView(e.code === "Digit1" ? "columns" : "details");
  }
  if (e.ctrlKey && !e.shiftKey && k === "g") {
    // Ctrl+G: "See all" photo grid on/off. Ctrl+[ / Ctrl+]: smaller / bigger thumbnails.
    e.preventDefault();
    return setGallery((v) => !v);
  }
  if (e.ctrlKey && (e.code === "BracketLeft" || e.code === "BracketRight")) {
    e.preventDefault();
    const step = e.code === "BracketRight" ? 20 : -20;
    return setGalleryPx((v) => Math.max(GALLERY_MIN, Math.min(GALLERY_MAX, v + step)));
  }
  if (e.ctrlKey && e.shiftKey && k === "p") {
    e.preventDefault();
    return setPreviewContents((v) => !v);
  }
  if (e.ctrlKey && e.code === "Backslash") {
    e.preventDefault();
    return shared.openSplit(paneId, { kind: "explorer", base, path: current });
  }
  if (e.ctrlKey && e.code === "Backquote" && shared.shells.length) {
    // Ctrl+`: terminal below. Ctrl+Shift+`: terminal in a new tab.
    e.preventDefault();
    const term = { kind: "terminal" as const, shell: shared.shells[0], cwd: current, linkedPane: paneId };
    return e.shiftKey ? shared.openTab(term) : shared.openSplit(paneId, term);
  }

  // Type to filter: letters go into the filter while the keyboard stays on the list,
  // so arrows, → and Enter keep working on the results.
  // ("?" can't be in a Windows file name, so it's kept for the shortcuts list.)
  if (e.key.length === 1 && e.key !== "?" && (e.key !== " " || filter) && !e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault();
    changeFilter(filter + e.key);
    return;
  }
  if (filter && !e.ctrlKey && !e.altKey) {
    if (e.key === "Backspace") {
      e.preventDefault();
      return changeFilter(filter.slice(0, -1));
    }
    if (e.key === "Escape") {
      e.preventDefault();
      return setFilter("");
    }
    // Leaving the column ends its search.
    if (e.key === "ArrowLeft") setFilter("");
    if (e.key === "Enter") {
      e.preventDefault();
      const fl = navList(filterCol);
      const cur = selectedEntry(filterCol);
      const target = cur && fl.some((x) => x.path === cur.path) ? cur : fl[0];
      if (target) void openResult(filterCol, target);
      return;
    }
  }

  const col = view === "details" ? lastIdx : activeCol;
  const list = navList(col);
  const sel = selectedEntry(col);
  const idx = sel ? list.findIndex((x) => x.path === sel.path) : -1;

  const chosen = selection(col);
  if (e.ctrlKey && e.shiftKey && k === "c") {
    e.preventDefault();
    return copyPath(chosen.length ? chosen.map((x) => x.path) : current);
  }
  if (e.ctrlKey && k === "a") {
    e.preventDefault();
    return selectAll(col);
  }
  if (e.ctrlKey && e.shiftKey && k === "n") {
    e.preventDefault();
    return newFolder();
  }
  if (e.ctrlKey && !e.shiftKey && (k === "c" || k === "x")) {
    setClip(chosen, k === "x");
    return;
  }
  if (e.ctrlKey && k === "v") return paste();
  if (e.altKey && e.key === "Enter") {
    e.preventDefault();
    return properties(sel?.path ?? current);
  }

  switch (e.key) {
    case "ArrowDown":
    case "ArrowUp": {
      e.preventDefault();
      if (!list.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = idx < 0 ? 0 : Math.max(0, Math.min(list.length - 1, idx + step));
      if (next === idx) return;
      if (e.shiftKey) void pick(col, list[next], { ctrl: false, shift: true });
      else if (view === "details") selectOnly(list[next]);
      else void select(col, list[next]);
      return;
    }
    case "ArrowRight": {
      e.preventDefault();
      if (view === "details") {
        if (sel?.isDir) void enterFolder(col, sel);
        return;
      }
      if (!sel?.isDir) return;
      const child = visible(col + 1);
      if (child.length) void select(col + 1, child[0]);
      // An empty folder: move into its column anyway, so Ctrl+V and Ctrl+Shift+N act on it.
      else if (columns[col + 1] && columns[col + 1].path === sel.path) setActiveCol(col + 1);
      return;
    }
    case "ArrowLeft":
    case "Backspace": {
      e.preventDefault();
      if (view === "details" || e.key === "Backspace") return goUp();
      if (activeCol === 0) return;
      setColumns((prev) => prev.slice(0, col + 1).map((c, i) => (i === col ? { ...c, selected: null } : c)));
      setActiveCol(col - 1);
      return;
    }
    case "Enter":
      if (!sel) return;
      // Ctrl+Enter: folder in a new tab. Shift+Enter: folder in the split below.
      if (sel.isDir && e.ctrlKey) return shared.openTab({ kind: "explorer", base: sel.path, path: sel.path });
      if (sel.isDir && e.shiftKey)
        return shared.openSplit(paneId, { kind: "explorer", base: sel.path, path: sel.path });
      openEntry(col, sel);
      return;
    case "F2":
      // Shift+F2 renames the tab instead (handled by the app).
      if (sel && !sel.appId && !e.shiftKey) setRenaming(sel.path);
      return;
    case "Delete":
      // Shift+Delete skips the Recycle Bin, as in Windows Explorer. Both ask first.
      void (e.shiftKey ? deletePermanently(chosen) : trash(chosen));
      return;
    case "Escape":
      if (!marked.length && gallery) setGallery(false);
      setMarked([]);
      return;
    case "F5":
      e.preventDefault();
      if (isApps(current)) refreshApps();
      else void reload();
      return;
    case "Home":
    case "End":
    case "PageUp":
    case "PageDown": {
      e.preventDefault();
      if (!list.length) return;
      const page = 10;
      const next =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? list.length - 1
            : Math.max(0, Math.min(list.length - 1, (idx < 0 ? 0 : idx) + (e.key === "PageDown" ? page : -page)));
      if (next === idx) return;
      if (e.shiftKey) void pick(col, list[next], { ctrl: false, shift: true });
      else if (view === "details") selectOnly(list[next]);
      else void select(col, list[next]);
      return;
    }
  }
}
