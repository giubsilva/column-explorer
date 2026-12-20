// A file pane's navigation and selection: the open columns, history, the filter, picked items,
// and reloading when files change. Split out of ExplorerPane.tsx (step 5).
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Column, Entry, Location, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { ancestors, APPS, chainFrom, isApps, parentOf, samePath } from "../lib/paths";
import { fuzzyFilter } from "../lib/fuzzy";
import { startDrag } from "../lib/dnd";
import { markFirstFolder } from "../lib/perf";
import { loadApps } from "./apps";
import type { Mods } from "./ColumnView";
import { sortEntries, type Sort } from "./DetailsView";
import { setFolderSort, sortOf, useFolderSorts } from "./folderSort";

/** Navigation asked for from outside the pane (the sidebar). */
export type NavRequest = { seq: number; base: string; path: string; select?: string; rename?: boolean };

export interface PaneNavigationOptions {
  paneId: string;
  start: Location;
  navRequest: NavRequest | null;
  /** The folder on screen, and the folder in the first column. */
  onLocation: (path: string, base: string) => void;
  shared: Shared;
  view: ViewMode;
  showPreview: boolean;
}

export function usePaneNavigation(o: PaneNavigationOptions) {
  const { shared, view, showPreview } = o;
  // The code below reads these as props.x, as it did in ExplorerPane.
  const props = { paneId: o.paneId, start: o.start, navRequest: o.navRequest, onLocation: o.onLocation };
  const toast = shared.toast;

  const [columns, setColumns] = useState<Column[]>([]);
  const [activeCol, setActiveCol] = useState(0);
  const [history, setHistory] = useState<{ list: Location[]; idx: number }>({ list: [], idx: -1 });
  const [filter, setFilter] = useState("");
  /** The column the filter applies to (the one you were in when you started typing). */
  const [filterCol, setFilterCol] = useState(0);
  const [renaming, setRenaming] = useState<string | null>(null);

  /** Each folder's own sort order (shared with the other panes). */
  const folderSorts = useFolderSorts();
  /** Several items picked with Ctrl/Shift, all in column `markedCol`. */
  const [marked, setMarked] = useState<string[]>([]);
  const [markedCol, setMarkedCol] = useState(-1);
  /** Where a Shift range starts. */
  const [anchor, setAnchor] = useState<string | null>(null);

  // Each navigation bumps this; slower, older folder loads see a new value and drop their result.
  const navToken = useRef(0);
  // loadDir reads the setting from a ref, so the navigation functions keep their identity when it flips.
  // A layout effect sets it before the reload effect below runs.
  const showHiddenRef = useRef(shared.showHidden);
  useLayoutEffect(() => {
    showHiddenRef.current = shared.showHidden;
  }, [shared.showHidden]);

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

  /**
   * Load the columns for `loc`: one per folder from `loc.base` down to `loc.path`.
   * Changes no state. Gives null when a newer navigation started meanwhile.
   */
  const loadLocation = useCallback(
    async (loc: Location, select?: string): Promise<Column[] | null> => {
      const token = ++navToken.current;
      const chain = chainFrom(loc.base, loc.path);
      const cols = await Promise.all(chain.map(loadDir));
      if (token !== navToken.current) return null;
      // Use the on-disk spelling of each name so highlights match even if the path was typed in another case.
      const match = (c: Column, p: string | undefined) =>
        p ? (c.entries.find((e) => samePath(e.path, p))?.path ?? p) : null;
      cols.forEach((c, i) => (c.selected = match(c, chain[i + 1])));
      if (select) cols[cols.length - 1].selected = match(cols[cols.length - 1], select);
      return cols;
    },
    [loadDir],
  );

  /** Show columns from loadLocation, and add the place to the history unless `push` is false. */
  const showLocation = useCallback(
    (cols: Column[], path: string, push = true) => {
      setColumns(cols);
      setActiveCol(cols.length - 1);
      setFilter("");
      setRenaming(null);
      setMarked([]);
      if (push) pushHistory({ base: cols[0].path, path });
    },
    [pushHistory],
  );

  /** Show `loc.path` with one column per folder from `loc.base` down to it. */
  const goTo = useCallback(
    async (loc: Location, opts: { push?: boolean; select?: string } = {}) => {
      const cols = await loadLocation(loc, opts.select);
      if (cols) showLocation(cols, loc.path, opts.push !== false);
    },
    [loadLocation, showLocation],
  );

  // First load. It never fails: loadDir shows a folder's error in its column.
  // State changes only when the load is done (in .then), never straight from the effect.
  useEffect(() => {
    void loadLocation(props.start).then((cols) => cols && showLocation(cols, props.start.path));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Start-up timing: the first folder of the window is on screen.
  useEffect(() => {
    if (columns.length && !columns[0].loading) markFirstFolder();
  }, [columns]);

  // Sidebar clicks.
  useEffect(() => {
    const nav = props.navRequest;
    if (!nav) return;
    void loadLocation({ base: nav.base, path: nav.path }, nav.select).then((cols) => {
      if (!cols) return;
      showLocation(cols, nav.path);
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

  /**
   * Start or change the filter, on the column the keyboard is in. As you type, the best match
   * is picked (without opening it), like a launcher menu.
   */
  const changeFilter = (text: string) => {
    const col = filter ? filterCol : view === "details" ? lastIdx : Math.max(0, Math.min(activeCol, lastIdx));
    if (!filter) setFilterCol(col);
    setFilter(text);
    if (!text.trim()) return;
    const entries = columns[col]?.entries ?? [];
    const first = fuzzyFilter(entries, text, (e) => e.name)[0];
    if (!first || columns[col]?.selected === first.path) return;
    if (view === "details") selectOnly(first);
    else void select(col, first);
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
  const reloadAfterRename = useRef(false);
  // An effect event: the listener below lives as long as the pane, and this sees the latest state.
  const onDirChanged = useEffectEvent((path: string) => {
    if (!columns.some((c) => samePath(c.path, path))) return;
    if (renaming) reloadAfterRename.current = true;
    else void reload(undefined, true);
  });
  const watchKey = columns.map((c) => c.path).join("\n");
  useEffect(() => {
    api.watchFolders(props.paneId, watchKey ? watchKey.split("\n") : []).catch(() => {});
  }, [watchKey, props.paneId]);
  useEffect(() => {
    const off = listen<string>("dir-changed", (ev) => onDirChanged(ev.payload));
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

  return {
    columns,
    setColumns,
    activeCol,
    setActiveCol,
    history,
    filter,
    setFilter,
    filterCol,
    renaming,
    setRenaming,
    marked,
    setMarked,
    markedCol,
    markedSet,
    current,
    base,
    lastIdx,
    sort,
    setSort,
    visible,
    queryFor,
    changeFilter,
    navList,
    selectedEntry,
    previewEntry,
    select,
    selectOnly,
    pick,
    selectAll,
    selection,
    onDragStart,
    reload,
    changed,
    navigateTyped,
    enterFolder,
    goUp,
    goHistory,
  };
}
