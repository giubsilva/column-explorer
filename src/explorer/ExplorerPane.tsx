import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Entry, Location, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { stored } from "../lib/storage";
import { parentOf } from "../lib/paths";
import { formatSize, kindOf } from "../lib/format";
import { Toolbar } from "./Toolbar";
import { Gallery } from "./Gallery";
import { Preview } from "./Preview";
import { ICON_SIZES, stepSize } from "../lib/sizes";
import { ColumnView } from "./ColumnView";
import { DetailsView, type SortKey } from "./DetailsView";
import { ContextMenu } from "../ui/ContextMenu";
import { fileActions } from "./fileActions";
import { usePaneMenus, type Menu } from "./paneMenus";
import { handlePaneKey } from "./paneKeys";
import { usePaneNavigation, type NavRequest } from "./usePaneNavigation";
import { focusActiveList } from "../lib/focus";

interface Props {
  paneId: string;
  start: Location;
  /** This pane has keyboard focus (its tab is showing and it's the focused pane). */
  active: boolean;
  canClose: boolean;
  shared: Shared;
  /** Navigation asked for from outside (the sidebar). */
  navRequest: NavRequest | null;
  onFocus: () => void;
  /** The folder on screen, and the folder in the first column. */
  onLocation: (path: string, base: string) => void;
}

export function ExplorerPane(props: Props) {
  const { shared } = props;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [view, setView] = useState<ViewMode>(() => stored("view", "columns"));
  const [showPreview, setShowPreview] = useState<boolean>(() => stored("showPreview", true));
  const [previewContents, setPreviewContents] = useState<boolean>(() => stored("previewContents", true));
  /** "See all": the preview area shows every photo in the folder as thumbnails. */
  const [gallery, setGallery] = useState(false);
  const [galleryPx, setGalleryPx] = useState<number>(() => stored("galleryThumb", 160));
  const [widths, setWidths] = useState<number[]>([]);
  const root = useRef<HTMLDivElement>(null);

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

  const nav = usePaneNavigation({
    paneId: props.paneId,
    start: props.start,
    navRequest: props.navRequest,
    onLocation: props.onLocation,
    shared,
    view,
    showPreview,
  });
  const {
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
  } = nav;

  const filterBox = () => root.current?.querySelector<HTMLInputElement>(".filter-input") ?? null;
  const leaveFilter = (clear: boolean) => {
    if (clear) setFilter("");
    if (!focusActiveList()) filterBox()?.blur();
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

  const actions = fileActions({ shared, view, current, columns, activeCol, setRenaming, reload, changed, enterFolder });
  const { uninstall, openEntry, renameCommit } = actions;

  const menus = usePaneMenus({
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

  // Keyboard: the window listener below runs the latest handler.
  const onKey = (e: KeyboardEvent) =>
    handlePaneKey(e, {
      active: props.active,
      paneId: props.paneId,
      shared,
      root,
      menu,
      renaming,
      setRenaming,
      columns,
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
  // An effect event always runs the latest handler, so the window listener never goes stale.
  const onKeyEvent = useEffectEvent(onKey);
  useEffect(() => {
    // Every action the handler starts deals with its own errors.
    const h = (e: KeyboardEvent) => void onKeyEvent(e);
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
      onEdit={shared.openEditor}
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
          paneActive={props.active}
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
          paneActive={props.active}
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
