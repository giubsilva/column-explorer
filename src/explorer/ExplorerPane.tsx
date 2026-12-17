import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { Column, Entry, Location, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { stored } from "../lib/storage";
import { ancestors, APPS, chainFrom, isApps, parentOf, samePath } from "../lib/paths";
import { formatSize, kindOf } from "../lib/format";
import { Toolbar } from "./Toolbar";
import { fuzzyFilter } from "../lib/fuzzy";
import { Gallery } from "./Gallery";
import { Preview } from "./Preview";
import { loadApps } from "./apps";
import { ICON_SIZES, stepSize } from "../lib/sizes";
import { ColumnView, type Mods } from "./ColumnView";
import { startDrag } from "../lib/dnd";
import { markFirstFolder } from "../lib/perf";
import { setFolderSort, sortOf, useFolderSorts } from "./folderSort";
import { DetailsView, sortEntries, type Sort, type SortKey } from "./DetailsView";
import { ContextMenu } from "../ui/ContextMenu";
import { fileActions } from "./fileActions";
import { paneMenus, type Menu } from "./paneMenus";
import { handlePaneKey } from "./paneKeys";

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

  const actions = fileActions({ shared, view, current, columns, activeCol, setRenaming, reload, changed, enterFolder });
  const { uninstall, openEntry, renameCommit } = actions;

  const menus = paneMenus({
    shared,
    paneId: props.paneId,
    columns,
    activeCol,
    current,
    lastIdx,
    view,
    setView,
    showPreview,
    setShowPreview,
    previewContents,
    setPreviewContents,
    hotkey,
    toggleHotkey,
    sort,
    setSort,
    setMenu,
    menuSeq,
    root,
    marked,
    markedSet,
    setMarked,
    select,
    selectOnly,
    selectedEntry,
    selection,
    selectAll,
    setRenaming,
    reload,
    actions,
  });
  const { terminalItems, sortItems, viewItems, openMenu, buttonMenu } = menus;

  // Keyboard: the latest handler is kept in a ref so the window listener never goes stale.
  const onKey = (e: KeyboardEvent) =>
    handlePaneKey(e, {
      active: props.active,
      paneId: props.paneId,
      shared,
      root,
      menu,
      renaming,
      setRenaming,
      setColumns,
      activeCol,
      setActiveCol,
      lastIdx,
      current,
      base,
      view,
      setView,
      filter,
      setFilter,
      filterCol,
      changeFilter,
      gallery,
      setGallery,
      setGalleryPx,
      setPreviewContents,
      marked,
      setMarked,
      visible,
      navList,
      selectedEntry,
      selection,
      select,
      selectOnly,
      pick,
      selectAll,
      enterFolder,
      openResult,
      goUp,
      goHistory,
      reload,
      actions,
      menus,
    });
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
