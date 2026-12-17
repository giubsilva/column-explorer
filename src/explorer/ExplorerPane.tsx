import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Column, Entry, Location, ShellMenuItem, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { ancestors, APPS, chainFrom, isApps, parentOf, samePath } from "../lib/paths";
import { formatSize, kindOf } from "../lib/format";
import { Toolbar } from "./Toolbar";
import { fuzzyFilter } from "../lib/fuzzy";
import { Gallery, GALLERY_MAX, GALLERY_MIN } from "./Gallery";
import { Preview } from "./Preview";
import { AppIcon, loadApps } from "./apps";
import { confirmDialog } from "../ui/ConfirmDialog";
import { DEFAULT_TEXT, ICON_SIZES, stepSize, TEXT_SIZES } from "../lib/sizes";
import { ColumnView, type Mods } from "./ColumnView";
import { startDrag } from "../lib/dnd";
import { markFirstFolder } from "../lib/perf";
import { setFolderSort, sortOf, useFolderSorts } from "./folderSort";
import {
  AppWindow,
  Keyboard,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Folders,
  ClipboardPaste,
  Cloud,
  CloudDownload,
  Columns3,
  Copy,
  Ellipsis,
  ExternalLink,
  Eye,
  FileArchive,
  FilePlus,
  FolderPlus,
  FolderSearch,
  Globe,
  History,
  Link2,
  List,
  ListChecks,
  Palette,
  PanelRight,
  ScanEye,
  CaseSensitive,
  Shapes,
  PencilLine,
  Pin,
  Plus,
  RefreshCw,
  Rows2,
  Scissors,
  Share2,
  SquarePlus,
  SquareTerminal,
  Terminal,
  Trash2,
  Users,
  Wrench,
} from "lucide-react";
import { DetailsView, sortEntries, type Sort, type SortKey } from "./DetailsView";
import { ContextMenu, type MenuItem, type QuickAction } from "../ui/ContextMenu";

interface Props {
  paneId: string;
  start: Location;
  /** This pane has keyboard focus (its tab is showing and it's the focused pane). */
  active: boolean;
  canClose: boolean;
  shared: Shared;
  /** Navigation asked for from outside (the sidebar). */
  navRequest: { seq: number; base: string; path: string; select?: string; rename?: boolean } | null;
  onFocus: () => void;
  /** The folder on screen, and the folder in the first column. */
  onLocation: (path: string, base: string) => void;
}

type Menu = { x: number; y: number; items: (MenuItem | null)[]; quick?: QuickAction[] };

function stored<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

export function ExplorerPane(props: Props) {
  const { shared } = props;
  const [columns, setColumns] = useState<Column[]>([]);
  const [activeCol, setActiveCol] = useState(0);
  const [history, setHistory] = useState<{ list: Location[]; idx: number }>({ list: [], idx: -1 });
  const [filter, setFilter] = useState("");
  /** The column the filter applies to (the one you were in when you started typing). */
  const [filterCol, setFilterCol] = useState(0);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [view, setView] = useState<ViewMode>(() => stored("view", "columns"));
  const [showPreview, setShowPreview] = useState<boolean>(() => stored("showPreview", true));
  const [previewContents, setPreviewContents] = useState<boolean>(() => stored("previewContents", true));
  /** "See all": the preview area shows every photo in the folder as thumbnails. */
  const [gallery, setGallery] = useState(false);
  const [galleryPx, setGalleryPx] = useState<number>(() => stored("galleryThumb", 160));
  const [widths, setWidths] = useState<number[]>([]);
  /** Each folder's own sort order (shared with the other panes). */
  const folderSorts = useFolderSorts();
  /** Several items picked with Ctrl/Shift, all in column `markedCol`. */
  const [marked, setMarked] = useState<string[]>([]);
  const [markedCol, setMarkedCol] = useState(-1);
  /** Where a Shift range starts. */
  const [anchor, setAnchor] = useState<string | null>(null);
  const menuSeq = useRef(0);
  const root = useRef<HTMLDivElement>(null);

  // Each navigation bumps this; slower, older folder loads see a new value and drop their result.
  const navToken = useRef(0);
  const showHiddenRef = useRef(shared.showHidden);
  showHiddenRef.current = shared.showHidden;

  const toast = shared.toast;
  const fail = (e: unknown) => toast(errorText(e));
  const closeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => localStorage.setItem("view", JSON.stringify(view)), [view]);
  /** Whether Ctrl+Alt+E opens this app (a key on its Start menu shortcut). */
  const [hotkey, setHotkey] = useState(false);
  useEffect(() => {
    api
      .hotkeyStatus()
      .then(setHotkey)
      .catch(() => {});
  }, []);
  const toggleHotkey = async () => {
    try {
      await api.setHotkey(!hotkey);
      setHotkey(!hotkey);
      shared.toast(!hotkey ? "Ctrl+Alt+E now opens Column Explorer." : "Ctrl+Alt+E is off.");
    } catch (e) {
      fail(e);
    }
  };
  useEffect(() => localStorage.setItem("showPreview", JSON.stringify(showPreview)), [showPreview]);
  useEffect(() => localStorage.setItem("previewContents", JSON.stringify(previewContents)), [previewContents]);
  useEffect(() => localStorage.setItem("galleryThumb", JSON.stringify(galleryPx)), [galleryPx]);

  const loadDir = useCallback(async (path: string): Promise<Column> => {
    try {
      if (isApps(path)) return { path, entries: await loadApps(), selected: null };
      return { path, entries: await api.listDir(path, showHiddenRef.current), selected: null };
    } catch (e) {
      return { path, entries: [], selected: null, error: errorText(e) };
    }
  }, []);

  const pushHistory = useCallback((loc: Location) => {
    setHistory((h) => {
      const cur = h.list[h.idx];
      if (cur && samePath(cur.path, loc.path) && samePath(cur.base, loc.base)) return h;
      const list = [...h.list.slice(0, h.idx + 1), loc];
      return { list, idx: list.length - 1 };
    });
  }, []);

  /** Show `loc.path` with one column per folder from `loc.base` down to it. */
  const goTo = useCallback(
    async (loc: Location, opts: { push?: boolean; select?: string } = {}) => {
      const token = ++navToken.current;
      const chain = chainFrom(loc.base, loc.path);
      const cols = await Promise.all(chain.map(loadDir));
      if (token !== navToken.current) return;
      // Use the on-disk spelling of each name so highlights match even if the path was typed in another case.
      const match = (c: Column, p: string | undefined) =>
        p ? (c.entries.find((e) => samePath(e.path, p))?.path ?? p) : null;
      cols.forEach((c, i) => (c.selected = match(c, chain[i + 1])));
      if (opts.select) cols[cols.length - 1].selected = match(cols[cols.length - 1], opts.select);
      setColumns(cols);
      setActiveCol(cols.length - 1);
      setFilter("");
      setRenaming(null);
      setMarked([]);
      if (opts.push !== false) pushHistory({ base: chain[0], path: loc.path });
    },
    [loadDir, pushHistory],
  );

  // First load. goTo never fails: loadDir shows a folder's error in its column.
  useEffect(() => {
    void goTo(props.start);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Start-up timing: the first folder of the window is on screen.
  useEffect(() => {
    if (columns.length && !columns[0].loading) markFirstFolder();
  }, [columns]);

  // Sidebar clicks.
  useEffect(() => {
    const nav = props.navRequest;
    if (!nav) return;
    void goTo({ base: nav.base, path: nav.path }, { select: nav.select }).then(() => {
      if (nav.rename && nav.select) setRenaming(nav.select);
    });
  }, [props.navRequest?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = columns.length ? columns[columns.length - 1].path : "";
  const base = columns[0]?.path ?? "";
  const lastIdx = columns.length - 1;

  useEffect(() => {
    if (current) props.onLocation(current, base);
  }, [current, base]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every column in its own folder's sort order (worked out once per change, not on every render).
  const sortedCols = useMemo(
    () => columns.map((c) => sortEntries(c.entries, sortOf(folderSorts, c.path))),
    [columns, folderSorts],
  );
  // The Sort menu and the details headers change only the selected column's folder.
  const sortCol = view === "details" ? lastIdx : Math.max(0, Math.min(activeCol, lastIdx));
  const sortFolder = columns[sortCol]?.path ?? "";
  const sort = sortOf(folderSorts, sortFolder);
  const setSort = (change: (s: Sort) => Sort) => setFolderSort(sortFolder, change);
  const visible = useCallback(
    (i: number): Entry[] => {
      const col = columns[i];
      if (!col) return [];
      // While filtering, best matches come first; otherwise the chosen sort order.
      if (i !== filterCol || !filter.trim()) return sortedCols[i] ?? col.entries;
      return fuzzyFilter(col.entries, filter, (e) => e.name);
    },
    [columns, sortedCols, filter, filterCol],
  );
  const queryFor = (i: number) => (i === filterCol ? filter : "");

  /** Start or change the filter, on the column the keyboard is in. */
  const changeFilter = (text: string) => {
    if (!filter) setFilterCol(view === "details" ? lastIdx : Math.max(0, Math.min(activeCol, lastIdx)));
    setFilter(text);
  };

  // As you type, the best match is picked (without opening it), like a launcher menu.
  useEffect(() => {
    if (!filter.trim()) return;
    const first = visible(filterCol)[0];
    if (!first || columns[filterCol]?.selected === first.path) return;
    if (view === "details") selectOnly(first);
    else void select(filterCol, first);
  }, [filter, filterCol]); // eslint-disable-line react-hooks/exhaustive-deps

  const filterBox = () => root.current?.querySelector<HTMLInputElement>(".filter-input") ?? null;
  const leaveFilter = (clear: boolean) => {
    if (clear) setFilter("");
    filterBox()?.blur();
  };

  /** Enter on a search result: open a file, or step into a folder ready to search it next. */
  const openResult = async (col: number, target: Entry) => {
    setFilter("");
    if (!target.isDir) return openEntry(col, target);
    if (view === "details") return enterFolder(col, target);
    if (columns[col]?.selected !== target.path || columns[col + 1]?.path !== target.path) await select(col, target);
    setActiveCol(col + 1);
  };

  /** Keys pressed while typing in the filter box. */
  const onFilterKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    const col = filterCol;
    const list = navList(col);
    const sel = selectedEntry(col);
    const idx = sel ? list.findIndex((x) => x.path === sel.path) : -1;
    switch (e.key) {
      case "ArrowDown":
      case "ArrowUp": {
        e.preventDefault();
        if (!list.length) return;
        const next = Math.max(0, Math.min(list.length - 1, idx + (e.key === "ArrowDown" ? 1 : -1)));
        setActiveCol(col);
        setColumns((prev) =>
          prev.slice(0, col + 1).map((c, i) => (i === col ? { ...c, selected: list[next].path } : c)),
        );
        return;
      }
      case "Enter": {
        e.preventDefault();
        const target = sel && list.some((x) => x.path === sel.path) ? sel : list[0];
        if (!target) return;
        leaveFilter(true);
        return openResult(col, target);
      }
      case "Escape":
        e.preventDefault();
        leaveFilter(true);
        return;
      case "Backspace":
        if (!filter) leaveFilter(false);
        return;
    }
  };

  /** What arrow keys move through: the column list, or the details list in its sort order. */
  const navList = (i: number) => visible(i);

  const selectedEntry = (i: number): Entry | null => {
    const col = columns[i];
    return col?.entries.find((e) => e.path === col.selected) ?? null;
  };

  const previewEntry = useMemo(() => {
    if (view === "details" && !showPreview) return null;
    if (marked.length > 1) return null;
    const last = columns[columns.length - 1];
    const e = last?.entries.find((x) => x.path === last.selected);
    return e && !e.isDir ? e : null;
  }, [columns, view, showPreview, marked.length]);

  /**
   * Click on an item: select it, and if it's a folder open its contents in the next column.
   * Never fails (loadDir shows errors in the column), so callers may use `void`.
   */
  const select = async (col: number, entry: Entry) => {
    if (filter && col !== filterCol) setFilter("");
    setRenaming(null);
    setMarked([]);
    setAnchor(entry.path);
    setActiveCol(col);
    const already = columns[col]?.selected === entry.path && columns[col + 1]?.path === entry.path;
    if (already) {
      setColumns((prev) => prev.slice(0, col + 2).map((c, i) => (i === col + 1 ? { ...c, selected: null } : c)));
      return;
    }
    const token = ++navToken.current;
    const next = columns.slice(0, col + 1);
    next[col] = { ...next[col], selected: entry.path };
    if (!entry.isDir) return setColumns(next);
    // Keep a placeholder where the folder's column will go, so moving up and down
    // through folders never removes and re-adds a column (which made the view jump).
    setColumns([...next, { path: entry.path, entries: [], selected: null, loading: true }]);
    const child = await loadDir(entry.path);
    if (token !== navToken.current) return;
    setColumns([...next, child]);
    pushHistory({ base: next[0].path, path: entry.path });
  };

  /** Select without opening (details view). */
  const selectOnly = (entry: Entry) => {
    setRenaming(null);
    setMarked([]);
    setAnchor(entry.path);
    setActiveCol(lastIdx);
    setColumns((prev) => prev.map((c, i) => (i === prev.length - 1 ? { ...c, selected: entry.path } : c)));
  };

  const markedSet = useMemo(() => new Set(marked), [marked]);

  /** Ctrl+click toggles an item; Shift+click picks a range; a plain click selects one. */
  const pick = (col: number, entry: Entry, mods: Mods) => {
    if (!mods.ctrl && !mods.shift) {
      return view === "details" ? selectOnly(entry) : select(col, entry);
    }
    setRenaming(null);
    setActiveCol(col);
    const cursor = columns[col]?.selected;
    let next: string[];
    if (mods.shift) {
      const list = navList(col);
      const from = list.findIndex((e) => e.path === (anchor ?? cursor ?? entry.path));
      const to = list.findIndex((e) => e.path === entry.path);
      const [a, b] = from < 0 ? [to, to] : [Math.min(from, to), Math.max(from, to)];
      next = list.slice(a, b + 1).map((e) => e.path);
      if (from < 0) setAnchor(entry.path);
    } else {
      const startWith = markedCol === col && marked.length ? marked : cursor ? [cursor] : [];
      next = startWith.includes(entry.path) ? startWith.filter((p) => p !== entry.path) : [...startWith, entry.path];
      setAnchor(entry.path);
    }
    setMarked(next);
    setMarkedCol(col);
    // Several items selected: close the columns to the right, like opening nothing.
    setColumns((prev) => prev.slice(0, col + 1).map((c, i) => (i === col ? { ...c, selected: entry.path } : c)));
  };

  const selectAll = (col: number) => {
    const list = navList(col);
    if (!list.length) return;
    setMarked(list.map((e) => e.path));
    setMarkedCol(col);
    setColumns((prev) => prev.slice(0, col + 1));
  };

  /** What copy / cut / delete / drag act on: the picked items, or the selected one. */
  const selection = (col: number): Entry[] => {
    if (marked.length && markedCol === col) return (columns[col]?.entries ?? []).filter((e) => markedSet.has(e.path));
    const one = selectedEntry(col);
    return one ? [one] : [];
  };

  const onDragStart = (e: React.DragEvent, _col: number, entry: Entry) => {
    if (entry.appId) return e.preventDefault();
    const paths = markedSet.has(entry.path) ? [...marked] : [entry.path];
    startDrag(e, paths);
  };

  /**
   * Reload every column (after a change on disk), keeping selections that still exist.
   * `quiet`: a change made outside the app; also keeps the Ctrl/Shift picks that still exist.
   * Never fails (loadDir shows errors in the column), so callers may use `void`.
   */
  const reload = async (focus?: { dir: string; select: string | null }, quiet = false) => {
    if (!columns.length) return;
    const token = ++navToken.current;
    let cols = await Promise.all(columns.map((c) => loadDir(c.path)));
    if (token !== navToken.current) return;
    for (let i = 0; i < cols.length; i++) {
      const old = columns[i].selected;
      const stillThere = old && cols[i].entries.some((e) => samePath(e.path, old));
      cols[i].selected = stillThere ? old : null;
      if (!stillThere && i < cols.length - 1) {
        cols = cols.slice(0, i + 1);
        break;
      }
    }
    if (focus) {
      const i = cols.findIndex((c) => samePath(c.path, focus.dir));
      if (i >= 0) {
        cols = cols.slice(0, i + 1);
        cols[i].selected = focus.select;
        const picked = cols[i].entries.find((e) => e.path === focus.select);
        if (picked?.isDir && view === "columns") cols.push(await loadDir(picked.path));
        if (token !== navToken.current) return;
        setActiveCol(i);
      }
    }
    setColumns(cols);
    setActiveCol((a) => Math.min(a, cols.length - 1));
    if (!quiet) return setMarked([]);
    const exists = new Set(cols.flatMap((c) => c.entries.map((e) => e.path)));
    setMarked((m) => m.filter((x) => exists.has(x)));
  };

  // Changes made outside the app (a download, another program, a USB stick): the open
  // folders are watched, and a folder that changed reloads. A rename in progress waits.
  const latest = useRef({ reload, columns, renaming });
  latest.current = { reload, columns, renaming };
  const reloadAfterRename = useRef(false);
  const watchKey = columns.map((c) => c.path).join("\n");
  useEffect(() => {
    api.watchFolders(props.paneId, watchKey ? watchKey.split("\n") : []).catch(() => {});
  }, [watchKey, props.paneId]);
  useEffect(() => {
    const off = listen<string>("dir-changed", (ev) => {
      const now = latest.current;
      if (!now.columns.some((c) => samePath(c.path, ev.payload))) return;
      if (now.renaming) reloadAfterRename.current = true;
      else void now.reload(undefined, true);
    });
    return () => {
      void off.then((f) => f());
      api.watchFolders(props.paneId, []).catch(() => {});
    };
  }, [props.paneId]);
  useEffect(() => {
    if (renaming || !reloadAfterRename.current) return;
    reloadAfterRename.current = false;
    void reload(undefined, true);
  }, [renaming]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload when files change elsewhere in the app or the hidden-files setting flips.
  const firstRefresh = useRef(true);
  useEffect(() => {
    if (firstRefresh.current) {
      firstRefresh.current = false;
      return;
    }
    void reload();
  }, [shared.refreshKey, shared.showHidden]); // eslint-disable-line react-hooks/exhaustive-deps

  /** After this pane changes files: reload here (optionally selecting something) and everywhere else. */
  const changed = async (focus?: { dir: string; select: string | null }) => {
    await reload(focus);
    firstRefresh.current = true; // skip the echo of our own bump
    shared.bumpRefresh();
  };

  const navigateTyped = async (raw: string) => {
    const path = raw.replace(/^"|"$/g, "");
    if (/^apps:?$/i.test(path.trim())) return goTo({ base: APPS, path: APPS });
    try {
      const info = await api.fileInfo(path);
      const dir = info.isDir ? info.path : (parentOf(info.path) ?? info.path);
      const keepBase = base && ancestors(dir).some((a) => samePath(a, base));
      await goTo(
        { base: keepBase ? base : ancestors(dir)[0], path: dir },
        { select: info.isDir ? undefined : info.path },
      );
    } catch {
      toast(`Can't find "${path}".`);
    }
  };

  /** Open a folder: in columns view as the next column, in details view as the new current folder. */
  const enterFolder = (col: number, entry: Entry) => {
    if (view === "columns") return select(col, entry);
    const keepBase = ancestors(entry.path).some((a) => samePath(a, base));
    return goTo({ base: keepBase ? base : entry.path, path: entry.path });
  };

  const goUp = () => {
    const up = parentOf(current);
    if (!up) return;
    const keepBase = ancestors(up).some((a) => samePath(a, base));
    void goTo({ base: keepBase ? base : up, path: up }, { select: current });
  };

  const goHistory = (delta: number) => {
    const idx = history.idx + delta;
    const loc = history.list[idx];
    if (!loc) return;
    setHistory((h) => ({ ...h, idx }));
    void goTo(loc, { push: false });
  };

  /** Uninstall an app, after a popup that says exactly what will happen. */
  const uninstall = async (entry: Entry) => {
    const id = entry.appId;
    if (!id) return;
    try {
      const plan = await api.uninstallPlan(id, entry.name);
      const message =
        plan.kind === "store"
          ? `${entry.name} and its data will be removed from this PC.`
          : plan.kind === "program"
            ? `This starts the uninstaller for "${plan.target}". It may ask you to confirm again or for admin permission.`
            : `Windows doesn't list an uninstaller for ${entry.name}. Its "Installed apps" page will open so you can remove it there.`;
      const ok = await confirmDialog({
        title: `Uninstall ${entry.name}?`,
        message,
        confirmLabel: plan.kind === "settings" ? "Open Installed apps" : "Uninstall",
        danger: plan.kind !== "settings",
        icon: <AppIcon id={id} size={32} fetch={48} />,
      });
      if (!ok) return;
      const result = await api.uninstallApp(id, entry.name);
      if (result === "removed") {
        toast(`${entry.name} was uninstalled.`);
        await loadApps(true);
        void reload();
      } else if (result === "started") {
        toast(`The ${plan.target} uninstaller is open. Press F5 here when it's done.`);
      }
    } catch (e) {
      fail(e);
    }
  };

  const openEntry = (col: number, entry: Entry) => {
    if (entry.appId) {
      api.launchApp(entry.appId).then(() => toast(`Opening ${entry.name}…`), fail);
      return;
    }
    if (entry.isDir) void enterFolder(col, entry);
    else api.open(entry.path).catch(fail);
  };

  /** The folder that paste / new folder act on. */
  const targetFolder = () => (view === "details" ? current : (columns[activeCol]?.path ?? current));

  const newFolder = async (dir = targetFolder()) => {
    if (!dir || isApps(dir)) return;
    try {
      const created = await api.createFolder(dir);
      await changed({ dir, select: created });
      setRenaming(created);
    } catch (e) {
      fail(e);
    }
  };

  const newTextFile = async (dir = targetFolder()) => {
    if (isApps(dir)) return;
    try {
      const created = await api.createFile(dir);
      await changed({ dir, select: created });
      setRenaming(created);
    } catch (e) {
      fail(e);
    }
  };

  const renameCommit = async (path: string, newName: string) => {
    setRenaming(null);
    try {
      const to = await api.renamePath(path, newName);
      await changed({ dir: parentOf(to) ?? to, select: to });
    } catch (e) {
      fail(e);
    }
  };

  const trash = async (items: Entry[]) => {
    items = items.filter((x) => !x.appId);
    if (!items.length) return;
    const what = items.length === 1 ? `"${items[0].name}"` : `these ${items.length} items`;
    if (!window.confirm(`Move ${what} to the Recycle Bin?`)) return;
    try {
      await api.deleteToTrash(items.map((e) => e.path));
      await changed();
    } catch (e) {
      fail(e);
    }
  };

  const copyPath = (paths: string | string[]) => {
    const list = Array.isArray(paths) ? paths : [paths];
    navigator.clipboard
      .writeText(list.map((p) => `"${p}"`).join("\r\n"))
      .then(() => toast(list.length === 1 ? "Path copied." : `${list.length} paths copied.`), fail);
  };

  const setClip = (items: Entry[], cut: boolean) => {
    items = items.filter((x) => !x.appId);
    if (!items.length) return;
    shared.setClipboard({ paths: items.map((e) => e.path), cut });
    const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} items`;
    toast(`${cut ? "Cut" : "Copied"} ${what}. Paste with Ctrl+V.`);
  };

  const paste = async (dir = targetFolder()) => {
    const clip = shared.clipboard;
    if (!clip || !dir || isApps(dir)) return;
    try {
      const made = await api.pasteItems(clip.paths, dir, clip.cut);
      if (clip.cut) shared.setClipboard(null);
      await changed({ dir, select: made[made.length - 1] ?? null });
    } catch (e) {
      fail(e);
    }
  };

  const compress = async (items: Entry[]) => {
    toast("Compressing…");
    try {
      const zip = await api.compressToZip(items.map((e) => e.path));
      await changed({ dir: parentOf(zip) ?? zip, select: zip });
      toast("ZIP file created.");
    } catch (e) {
      fail(e);
    }
  };

  const keepOnDevice = async (entry: Entry, keep: boolean) => {
    try {
      await api.setKeepOnDevice(entry.path, keep);
      toast(keep ? "Downloading and keeping it on this device." : "Freeing up space. It stays available online.");
      await changed();
    } catch (e) {
      fail(e);
    }
  };

  const properties = (path: string) => api.showProperties(path).catch(fail);

  /** Read the installed apps again and show them. reload uses the same new list, and shows a failure in the column. */
  const refreshApps = () => {
    loadApps(true).catch(() => {});
    void reload();
  };

  const terminalItems = (cwd: string): (MenuItem | null)[] => [
    ...shared.shells.map((s) => ({
      label: `${s.label} in a new tab`,
      icon: Terminal,
      action: () => shared.openTab({ kind: "terminal", shell: s, cwd, linkedPane: props.paneId }),
    })),
    null,
    ...shared.shells.map((s) => ({
      label: `${s.label} in split screen`,
      icon: Rows2,
      action: () => shared.openSplit(props.paneId, { kind: "terminal", shell: s, cwd, linkedPane: props.paneId }),
    })),
    ...(shared.profiles.length
      ? [
          null,
          {
            label: "Profiles",
            icon: SquareTerminal,
            children: shared.profiles.flatMap((pr) => [
              { label: `${pr.name} in a new tab`, action: () => shared.openProfile(pr, cwd, props.paneId, false) },
              { label: `${pr.name} in split screen`, action: () => shared.openProfile(pr, cwd, props.paneId, true) },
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
        ],
        quick,
      });
      return;
    }

    if (entry) {
      const items: (MenuItem | null)[] = [
        { label: "Open", icon: ExternalLink, shortcut: "Enter", action: () => openEntry(col, entry) },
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
                action: () => shared.openSplit(props.paneId, { kind: "explorer", base: entry.path, path: entry.path }),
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

  // Keyboard: the latest handler is kept in a ref so the window listener never goes stale.
  const onKey = (e: KeyboardEvent) => {
    if (!props.active) return;
    const target = e.target as HTMLElement;
    // The sidebar, menus and pop-up panels handle their own keys.
    if (target.closest?.(".sidebar, .context-menu, .modal, .tutorial-card")) return;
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
      return shared.openSplit(props.paneId, { kind: "explorer", base, path: current });
    }
    if (e.ctrlKey && e.code === "Backquote" && shared.shells.length) {
      // Ctrl+`: terminal below. Ctrl+Shift+`: terminal in a new tab.
      e.preventDefault();
      const term = { kind: "terminal" as const, shell: shared.shells[0], cwd: current, linkedPane: props.paneId };
      return e.shiftKey ? shared.openTab(term) : shared.openSplit(props.paneId, term);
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
        const child = visible(col + 1);
        if (sel?.isDir && child.length) void select(col + 1, child[0]);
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
          return shared.openSplit(props.paneId, { kind: "explorer", base: sel.path, path: sel.path });
        openEntry(col, sel);
        return;
      case "F2":
        // Shift+F2 renames the tab instead (handled by the app).
        if (sel && !sel.appId && !e.shiftKey) setRenaming(sel.path);
        return;
      case "Delete":
        void trash(chosen);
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
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    // Every action the handler starts deals with its own errors.
    const h = (e: KeyboardEvent) => void onKeyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const cutPaths = useMemo(() => new Set(shared.clipboard?.cut ? shared.clipboard.paths : []), [shared.clipboard]);
  const lastCol = columns[lastIdx];

  // The photos and videos next to the previewed file, for "See all".
  const media = previewEntry
    ? navList(lastIdx).filter((e) => {
        const k = kindOf(e.extension, e.isDir);
        return k === "image" || k === "video";
      })
    : [];
  const showGallery = gallery && media.length > 0;
  const previewArea = !previewEntry ? null : showGallery ? (
    <Gallery
      items={media}
      selected={previewEntry.path}
      size={galleryPx}
      onSize={setGalleryPx}
      onPick={(e) => (view === "details" ? selectOnly(e) : select(lastIdx, e))}
      onOpen={(e) => openEntry(lastIdx, e)}
      onClose={() => setGallery(false)}
    />
  ) : (
    <Preview
      entry={previewEntry}
      contents={previewContents}
      onUninstall={uninstall}
      mediaCount={media.length}
      onSeeAll={() => setGallery(true)}
    />
  );
  const countCol = filter ? filterCol : lastIdx;
  const shown = visible(countCol).length;
  const total = columns[countCol]?.entries.length ?? 0;

  return (
    <section
      className={`pane explorer-pane ${props.active ? "focused" : ""}`}
      ref={root}
      onMouseDown={props.onFocus}
      onWheel={(e) => {
        // Ctrl + mouse wheel changes icon size, like Windows Explorer.
        if (!e.ctrlKey || e.deltaY === 0) return;
        shared.setIconSize(stepSize(ICON_SIZES, shared.iconSize, e.deltaY < 0 ? 1 : -1));
      }}
    >
      <Toolbar
        location={current}
        canBack={history.idx > 0}
        canForward={history.idx < history.list.length - 1}
        canUp={!!parentOf(current)}
        filter={filter}
        view={view}
        canClose={props.canClose}
        onBack={() => goHistory(-1)}
        onForward={() => goHistory(1)}
        onUp={goUp}
        onRefresh={() => reload()}
        onNavigate={navigateTyped}
        onFilter={changeFilter}
        onFilterKey={onFilterKey}
        onViewMenu={(e) => buttonMenu(e, viewItems())}
        onSortMenu={(e) => buttonMenu(e, sortItems())}
        sortAsc={sort.asc}
        onSplit={() => shared.openSplit(props.paneId, { kind: "explorer", base, path: current })}
        onTerminalMenu={(e) => buttonMenu(e, terminalItems(current))}
        onClose={() => shared.closePane(props.paneId)}
      />
      {view === "columns" ? (
        <ColumnView
          columns={columns}
          activeCol={activeCol}
          visible={visible}
          query={queryFor}
          widths={widths}
          cutPaths={cutPaths}
          marked={markedSet}
          markedCol={markedCol}
          renaming={renaming}
          previewEntry={previewEntry}
          preview={previewArea}
          onSelect={pick}
          onDragStart={onDragStart}
          onOpen={(entry) => {
            const col = columns.findIndex((c) => c.entries.some((x) => x.path === entry.path));
            openEntry(col, entry);
          }}
          onFocusColumn={setActiveCol}
          onContextMenu={openMenu}
          onRenameCommit={renameCommit}
          onRenameCancel={() => setRenaming(null)}
          onResize={(i, w) =>
            setWidths((prev) => {
              const next = [...prev];
              next[i] = w;
              return next;
            })
          }
        />
      ) : (
        <DetailsView
          entries={visible(lastIdx)}
          query={queryFor(lastIdx)}
          selected={lastCol?.selected ?? null}
          marked={markedCol === lastIdx ? markedSet : new Set()}
          folder={current}
          sort={sort}
          cutPaths={cutPaths}
          renaming={renaming}
          previewEntry={previewEntry}
          preview={previewArea}
          error={lastCol?.error}
          onSort={(key: SortKey) => setSort((s) => ({ ...s, key, asc: s.key === key ? !s.asc : true }))}
          onSelect={(entry, mods) => pick(lastIdx, entry, mods)}
          onDragStart={(e, entry) => onDragStart(e, lastIdx, entry)}
          onOpen={(entry) => openEntry(lastIdx, entry)}
          onContextMenu={(e, entry) => openMenu(e, lastIdx, entry)}
          onRenameCommit={renameCommit}
          onRenameCancel={() => setRenaming(null)}
        />
      )}
      <footer className="statusbar">
        <span>{filter ? `${shown} of ${total} items` : `${total} item${total === 1 ? "" : "s"}`}</span>
        {marked.length > 1 && <span>{marked.length} selected</span>}
        {previewEntry && !previewEntry.appId && <span>{formatSize(previewEntry.size)}</span>}
        {shared.clipboard && (
          <span>
            {shared.clipboard.cut ? "Cut" : "Copied"}: {shared.clipboard.paths.length} item
            {shared.clipboard.paths.length === 1 ? "" : "s"} (Ctrl+V to paste)
          </span>
        )}
      </footer>
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
    </section>
  );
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
