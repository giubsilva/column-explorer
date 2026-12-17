// The file pane's menus: Sort, View, terminal and New, plus the right-click menus (rightClickMenu.tsx).
// Split out of ExplorerPane.tsx (step 5); the pane passes in what the menus need.
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { Column, Entry, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { DEFAULT_TEXT, ICON_SIZES, TEXT_SIZES } from "../lib/sizes";
import type { Sort, SortKey } from "./DetailsView";
import type { FileActions } from "./fileActions";
import type { MenuItem, QuickAction } from "../ui/ContextMenu";
import { rightClickMenus } from "./rightClickMenu";
import {
  Keyboard,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Folders,
  Columns3,
  FilePlus,
  FolderPlus,
  List,
  PanelRight,
  ScanEye,
  CaseSensitive,
  Shapes,
  Rows2,
  SquareTerminal,
  Terminal,
} from "lucide-react";

/** An open menu: where it is, its items and the quick buttons along its top. */
export type Menu = { x: number; y: number; items: (MenuItem | null)[]; quick?: QuickAction[] };

export interface PaneMenuDeps {
  shared: Shared;
  paneId: string;
  columns: Column[];
  activeCol: number;
  current: string;
  lastIdx: number;
  view: ViewMode;
  setView: (v: ViewMode) => void;
  showPreview: boolean;
  setShowPreview: Dispatch<SetStateAction<boolean>>;
  previewContents: boolean;
  setPreviewContents: Dispatch<SetStateAction<boolean>>;
  hotkey: boolean;
  toggleHotkey: () => Promise<void>;
  sort: Sort;
  setSort: (change: (s: Sort) => Sort) => void;
  setMenu: Dispatch<SetStateAction<Menu | null>>;
  /** Bumped for each menu, so a slow OneDrive lookup only fills in the menu it was made for. */
  menuSeq: { current: number };
  root: RefObject<HTMLDivElement | null>;
  marked: string[];
  markedSet: Set<string>;
  setMarked: (paths: string[]) => void;
  select: (col: number, entry: Entry) => Promise<void>;
  selectOnly: (entry: Entry) => void;
  selectedEntry: (col: number) => Entry | null;
  selection: (col: number) => Entry[];
  selectAll: (col: number) => void;
  setRenaming: (path: string | null) => void;
  reload: () => Promise<void>;
  actions: FileActions;
}

export function paneMenus(d: PaneMenuDeps) {
  const { shared, paneId, view, setView, showPreview, setShowPreview } = d;
  const { previewContents, setPreviewContents, hotkey, toggleHotkey, sort, setSort } = d;
  const { newFolder, newTextFile } = d.actions;
  const fail = (e: unknown) => shared.toast(errorText(e));

  const terminalItems = (cwd: string): (MenuItem | null)[] => [
    ...shared.shells.map((s) => ({
      label: `${s.label} in a new tab`,
      icon: Terminal,
      action: () => shared.openTab({ kind: "terminal", shell: s, cwd, linkedPane: paneId }),
    })),
    null,
    ...shared.shells.map((s) => ({
      label: `${s.label} in split screen`,
      icon: Rows2,
      action: () => shared.openSplit(paneId, { kind: "terminal", shell: s, cwd, linkedPane: paneId }),
    })),
    ...(shared.profiles.length
      ? [
          null,
          {
            label: "Profiles",
            icon: SquareTerminal,
            children: shared.profiles.flatMap((pr) => [
              { label: `${pr.name} in a new tab`, action: () => shared.openProfile(pr, cwd, paneId, false) },
              { label: `${pr.name} in split screen`, action: () => shared.openProfile(pr, cwd, paneId, true) },
            ]),
          },
        ]
      : []),
    null,
    {
      label: "Windows Terminal (separate window)",
      icon: SquareTerminal,
      action: () => void api.openWindowsTerminal(cwd).catch(fail),
    },
  ];

  const newItems = (dir: string): MenuItem[] => [
    { label: "Folder", icon: FolderPlus, shortcut: "Ctrl+Shift+N", action: () => void newFolder(dir) },
    { label: "Text document", icon: FilePlus, action: () => void newTextFile(dir) },
  ];

  const sortBy = (key: SortKey) =>
    setSort((s) => ({ ...s, key, asc: s.key === key ? s.asc : key === "name" || key === "type" }));
  const sortItems = (): (MenuItem | null)[] => [
    { label: "Name", checked: sort.key === "name", action: () => sortBy("name") },
    { label: "Date modified", checked: sort.key === "modified", action: () => sortBy("modified") },
    { label: "Date created", checked: sort.key === "created", action: () => sortBy("created") },
    { label: "Type", checked: sort.key === "type", action: () => sortBy("type") },
    { label: "Size", checked: sort.key === "size", action: () => sortBy("size") },
    null,
    {
      label: "Ascending",
      icon: ArrowUpNarrowWide,
      checked: sort.asc,
      action: () => setSort((s) => ({ ...s, asc: true })),
    },
    {
      label: "Descending",
      icon: ArrowDownWideNarrow,
      checked: !sort.asc,
      action: () => setSort((s) => ({ ...s, asc: false })),
    },
    null,
    {
      label: "Folders first",
      icon: Folders,
      checked: sort.foldersFirst !== false,
      action: () => setSort((s) => ({ ...s, foldersFirst: s.foldersFirst === false })),
    },
  ];

  const viewItems = (): (MenuItem | null)[] => [
    { label: "Columns", icon: Columns3, checked: view === "columns", action: () => setView("columns") },
    { label: "Details", icon: List, checked: view === "details", action: () => setView("details") },
    null,
    {
      label: "Details pane",
      icon: PanelRight,
      checked: view === "columns" || showPreview,
      disabled: view === "columns",
      action: () => setShowPreview((v) => !v),
    },
    null,
    {
      label: "Text size",
      icon: CaseSensitive,
      children: TEXT_SIZES.map((t) => ({
        label: t.label,
        checked: shared.textSize === t.px,
        shortcut: t.px === DEFAULT_TEXT ? "Ctrl+0" : undefined,
        action: () => shared.setTextSize(t.px),
      })),
    },
    {
      label: "Icon size",
      icon: Shapes,
      children: ICON_SIZES.map((t) => ({
        label: t.label,
        checked: shared.iconSize === t.px,
        action: () => shared.setIconSize(t.px),
      })),
    },
    null,
    {
      label: "Show preview",
      icon: ScanEye,
      checked: previewContents,
      disabled: view === "details" && !showPreview,
      action: () => setPreviewContents((v) => !v),
    },
    null,
    { label: "Open with Ctrl+Alt+E", icon: Keyboard, checked: hotkey, action: () => void toggleHotkey() },
  ];

  const rightClick = rightClickMenus(d, { terminalItems, newItems, viewItems });

  return { terminalItems, newItems, sortItems, viewItems, ...rightClick };
}

export type PaneMenus = ReturnType<typeof paneMenus>;
