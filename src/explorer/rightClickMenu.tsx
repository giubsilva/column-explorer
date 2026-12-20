// The file pane's right-click menus: for an item, for several items, for a folder's empty space,
// for apps; and the same menu from the keyboard (Shift+F10). Split out of paneMenus.tsx (step 5).
// A hook: it keeps the menu counter, and the pane's refs are only read in event handlers.
import { useRef } from "react";
import type { Entry, ShellMenuItem } from "../lib/types";
import { api, errorText } from "../lib/api";
import { isApps } from "../lib/paths";
import type { MenuItem, QuickAction } from "../ui/ContextMenu";
import type { PaneMenuDeps } from "./paneMenus";
import { canEdit } from "../editor/editorText";
import {
  AppWindow,
  ClipboardPaste,
  Cloud,
  CloudDownload,
  Copy,
  Ellipsis,
  ExternalLink,
  Eye,
  FileArchive,
  FilePen,
  FolderSearch,
  Globe,
  History,
  Link2,
  ListChecks,
  Palette,
  PencilLine,
  Pin,
  Plus,
  RefreshCw,
  Rows2,
  Scissors,
  Share2,
  SquarePlus,
  SquareTerminal,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";

/** The pane's other menus, which the right-click menus offer as submenus. */
export interface SubMenus {
  terminalItems: (cwd: string) => (MenuItem | null)[];
  newItems: (dir: string) => MenuItem[];
  viewItems: () => (MenuItem | null)[];
}

export function useRightClickMenus(d: PaneMenuDeps, sub: SubMenus) {
  const { shared, paneId, columns, activeCol, current, lastIdx, view } = d;
  const { setMenu, root } = d;
  /** Bumped for each menu, so a slow OneDrive lookup only fills in the menu it was made for. */
  const menuSeq = useRef(0);
  const { marked, markedSet, setMarked, select, selectOnly, selectedEntry, selection, selectAll } = d;
  const { setRenaming, reload } = d;
  const { uninstall, openEntry, trash, deletePermanently, copyPath, setClip, paste } = d.actions;
  const { compress, keepOnDevice, properties, refreshApps } = d.actions;
  const fail = (e: unknown) => shared.toast(errorText(e));
  const toast = shared.toast;
  const { terminalItems, newItems, viewItems } = sub;

  /** The real Windows menu ("Show more options"), opened after ours closes. */
  const windowsMenu = (path: string) =>
    setTimeout(() => api.shellMenuShow(path).then(shared.bumpRefresh).catch(fail), 60);

  /** Fill in the OneDrive submenu from the Windows menu, once it has loaded. */
  const loadOneDrive = (path: string, seq: number) => {
    const KNOWN = [
      "Share",
      "Copy link",
      "Manage access",
      "View online",
      "Version history",
      "Folder colour",
      "Folder color",
    ];
    api
      .shellMenuItems(path)
      .then((all: ShellMenuItem[]) => {
        const od = all.find((i) => /onedrive/i.test(i.label) && i.children.length);
        const found = od
          ? od.children.filter((c) => !c.children.length).map((c) => ({ label: c.label, labels: [od.label, c.label] }))
          : all.filter((i) => KNOWN.includes(i.label)).map((i) => ({ label: i.label, labels: [i.label] }));
        const children: MenuItem[] = found.map((f) => ({
          label: f.label,
          icon: oneDriveIcon(f.label),
          action: () => api.shellMenuInvoke(path, f.labels).then(shared.bumpRefresh).catch(fail),
        }));
        setMenu((m) => {
          if (!m || menuSeq.current !== seq) return m;
          const items = m.items
            .map((it) => (it?.label === "OneDrive" ? (children.length ? { ...it, children } : undefined) : it))
            .filter((it) => it !== undefined);
          return { ...m, items: trimSeparators(items) };
        });
      })
      .catch(() =>
        setMenu((m) =>
          m && menuSeq.current === seq
            ? { ...m, items: trimSeparators(m.items.filter((it) => it?.label !== "OneDrive")) }
            : m,
        ),
      );
  };

  const openMenu = (e: React.MouseEvent, col: number, entry: Entry | null) => {
    e.preventDefault();
    const seq = ++menuSeq.current;
    const folder = columns[col]?.path ?? current;
    const clip = shared.clipboard;
    const at = { x: e.clientX, y: e.clientY };
    // Only Shift+right-click offers it, so it is never in the everyday menu (#47).
    // Shift+F10 (keyboardMenu) passes no shiftKey, so it never offers it either.
    const forGood = (items: Entry[]): (MenuItem | null)[] =>
      e.shiftKey
        ? [
            null,
            {
              label: "Delete permanently",
              icon: Trash2,
              danger: true,
              shortcut: "Shift+Delete",
              action: () => void deletePermanently(items),
            },
          ]
        : [];

    // Right-clicking something outside the picked items selects just that item.
    if (entry && !markedSet.has(entry.path)) {
      if (view === "details") selectOnly(entry);
      else if (columns[col]?.selected !== entry.path) void select(col, entry);
      else setMarked([]);
    }
    const several = entry && markedSet.has(entry.path) && marked.length > 1 ? selection(col) : null;

    // Apps: open them, nothing else (they aren't files you can move or rename).
    if (entry?.appId || (!entry && isApps(folder))) {
      setMenu({
        ...at,
        items: entry
          ? [
              {
                label: `Open ${entry.name}`,
                icon: ExternalLink,
                shortcut: "Enter",
                action: () => openEntry(col, entry),
              },
              {
                label: "Copy name",
                icon: Link2,
                action: () => void navigator.clipboard.writeText(entry.name).then(() => toast("Name copied."), fail),
              },
              null,
              { label: "Uninstall…", icon: Trash2, danger: true, action: () => void uninstall(entry) },
            ]
          : [{ label: "Refresh", icon: RefreshCw, shortcut: "F5", action: refreshApps }],
      });
      return;
    }

    if (several) {
      const quick: QuickAction[] = [
        { label: "Cut", icon: Scissors, action: () => setClip(several, true) },
        { label: "Copy", icon: Copy, action: () => setClip(several, false) },
        { label: "Delete", icon: Trash2, danger: true, action: () => void trash(several) },
      ];
      setMenu({
        ...at,
        items: [
          { label: `${several.length} items selected`, disabled: true },
          null,
          { label: "Compress to ZIP file", icon: FileArchive, action: () => void compress(several) },
          {
            label: "Copy as path",
            icon: Link2,
            shortcut: "Ctrl+Shift+C",
            action: () => copyPath(several.map((x) => x.path)),
          },
          ...forGood(several),
        ],
        quick,
      });
      return;
    }

    if (entry) {
      const items: (MenuItem | null)[] = [
        { label: "Open", icon: ExternalLink, shortcut: "Enter", action: () => openEntry(col, entry) },
        ...(canEdit(entry)
          ? [{ label: "Edit in tab", icon: FilePen, action: () => shared.openEditor(entry.path) }]
          : []),
        ...(entry.isDir
          ? [
              {
                label: "Open in new tab",
                icon: SquarePlus,
                action: () => shared.openTab({ kind: "explorer", base: entry.path, path: entry.path }),
              },
              { label: "Open in new window", icon: AppWindow, action: () => api.openNewWindow(entry.path).catch(fail) },
              {
                label: "Open in split screen",
                icon: Rows2,
                action: () => shared.openSplit(paneId, { kind: "explorer", base: entry.path, path: entry.path }),
              },
              { label: "Pin to sidebar", icon: Pin, action: () => shared.pin(entry.path) },
            ]
          : [{ label: "Open with…", icon: AppWindow, action: () => api.openWith(entry.path).catch(fail) }]),
        { label: "Compress to ZIP file", icon: FileArchive, action: () => void compress([entry]) },
        { label: "Copy as path", icon: Link2, shortcut: "Ctrl+Shift+C", action: () => copyPath(entry.path) },
        {
          label: "Show in Windows Explorer",
          icon: FolderSearch,
          action: () => void api.revealInExplorer(entry.path).catch(fail),
        },
        { label: "Properties", icon: Wrench, shortcut: "Alt+Enter", action: () => void properties(entry.path) },
        null,
        ...(entry.sync
          ? [
              {
                label: "Always keep on this device",
                icon: CloudDownload,
                checked: entry.sync === "pinned",
                action: () => keepOnDevice(entry, true),
              },
              {
                label: "Free up space",
                icon: Cloud,
                disabled: entry.sync === "cloud",
                action: () => keepOnDevice(entry, false),
              },
              { label: "OneDrive", icon: Cloud, children: [{ label: "Loading…", disabled: true }] },
              null,
            ]
          : []),
        ...(entry.isDir
          ? [
              { label: "Open in terminal", icon: SquareTerminal, children: terminalItems(entry.path) },
              { label: "New", icon: Plus, children: newItems(entry.path) },
              null,
            ]
          : []),
        { label: "Show more options", icon: Ellipsis, action: () => windowsMenu(entry.path) },
        ...forGood([entry]),
      ];
      const quick: QuickAction[] = [
        { label: "Cut", icon: Scissors, action: () => setClip([entry], true) },
        { label: "Copy", icon: Copy, action: () => setClip([entry], false) },
        ...(clip && entry.isDir ? [{ label: "Paste", icon: ClipboardPaste, action: () => paste(entry.path) }] : []),
        { label: "Rename", icon: PencilLine, action: () => setRenaming(entry.path) },
        { label: "Delete", icon: Trash2, danger: true, action: () => void trash([entry]) },
      ];
      setMenu({ ...at, items: trimSeparators(items), quick });
      if (entry.sync) loadOneDrive(entry.path, seq);
    } else {
      const items: (MenuItem | null)[] = [
        { label: "View", icon: Eye, children: viewItems() },
        { label: "Refresh", icon: RefreshCw, shortcut: "F5", action: () => void reload() },
        { label: "Select all", icon: ListChecks, shortcut: "Ctrl+A", action: () => selectAll(col) },
        null,
        { label: "Paste", icon: ClipboardPaste, shortcut: "Ctrl+V", disabled: !clip, action: () => void paste(folder) },
        { label: "New", icon: Plus, children: newItems(folder) },
        null,
        { label: "Open in terminal", icon: SquareTerminal, children: terminalItems(folder) },
        { label: "Open in Windows Explorer", icon: FolderSearch, action: () => void api.open(folder).catch(fail) },
        { label: "Pin to sidebar", icon: Pin, action: () => shared.pin(folder) },
        { label: "Copy as path", icon: Link2, action: () => copyPath(folder) },
        { label: "Properties", icon: Wrench, action: () => void properties(folder) },
        null,
        { label: "Show more options", icon: Ellipsis, action: () => windowsMenu(folder) },
      ];
      setMenu({ ...at, items });
    }
  };

  const buttonMenu = (e: React.MouseEvent, items: (MenuItem | null)[]) => menuBelow(e.currentTarget, items);
  const menuBelow = (el: Element | null | undefined, items: (MenuItem | null)[]) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 4, items });
  };

  /** Shift+F10 or the Menu key: the right-click menu for the selection, opened beside it. */
  const keyboardMenu = () => {
    const col = view === "details" ? lastIdx : activeCol;
    const row = root.current?.querySelector<HTMLElement>(
      view === "details" ? ".drow.selected" : `[data-col="${col}"] .row.selected`,
    );
    const box = (
      row ?? root.current?.querySelector(view === "details" ? ".details-wrap" : `[data-col="${col}"]`)
    )?.getBoundingClientRect();
    if (!box) return;
    const fake = {
      preventDefault() {},
      stopPropagation() {},
      clientX: box.left + Math.min(40, box.width / 2),
      clientY: row ? box.bottom : box.top + 20,
    } as unknown as React.MouseEvent;
    openMenu(fake, col, row ? selectedEntry(col) : null);
  };

  return { windowsMenu, openMenu, buttonMenu, menuBelow, keyboardMenu };
}

/** Drop leading, trailing and doubled separators. */
function trimSeparators(items: (MenuItem | null)[]) {
  const out: (MenuItem | null)[] = [];
  for (const it of items) {
    if (it === null && (out.length === 0 || out[out.length - 1] === null)) continue;
    out.push(it);
  }
  while (out.length && out[out.length - 1] === null) out.pop();
  return out;
}

/** Icons for the OneDrive entries Windows provides. */
function oneDriveIcon(label: string) {
  const l = label.toLowerCase();
  if (l.includes("share")) return Share2;
  if (l.includes("link")) return Link2;
  if (l.includes("access")) return Users;
  if (l.includes("online")) return Globe;
  if (l.includes("colo")) return Palette;
  if (l.includes("version")) return History;
  return Cloud;
}
