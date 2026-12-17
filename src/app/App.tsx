import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileClipboard, TabGroup } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { baseName, parentOf, samePath } from "../lib/paths";
import { setDropHandler } from "../lib/dnd";
import { Sidebar } from "../sidebar/Sidebar";
import { TabBar, type TabInfo } from "./TabBar";
import { ContextMenu, type MenuItem } from "../ui/ContextMenu";
import { ExplorerPane } from "../explorer/ExplorerPane";
import { TutorialCard } from "./TutorialCard";
import { pressKeys, type Shortcut } from "./shortcuts";
import { GraduationCap, Keyboard, Search, Settings } from "lucide-react";
import { ConfirmHost } from "../ui/ConfirmDialog";
import { handleAppKey } from "./appKeys";
import { tabMenus } from "./tabMenus";
import { useTabs } from "./useTabs";
import { useAppSettings } from "./useAppSettings";

// Loaded when first needed, so the first folder shows sooner. The terminal (xterm) is
// the largest; it's fetched in the background once the first folder is on screen.
const loadTerminal = () => import("../terminal/TerminalPane");
const TerminalPane = lazy(() => loadTerminal().then((m) => ({ default: m.TerminalPane })));
const SettingsPanel = lazy(() => import("../settings/SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const SearchPanel = lazy(() => import("../search/SearchPanel").then((m) => ({ default: m.SearchPanel })));
const ShortcutsPanel = lazy(() => import("./ShortcutsPanel").then((m) => ({ default: m.ShortcutsPanel })));

export default function App() {
  // The sidebar and terminal lists from last time are drawn at once, then refreshed.
  const [refreshKey, setRefreshKey] = useState(0);
  const [clipboard, setClipboard] = useState<FileClipboard | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [home, setHome] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  /** The tutorial step on screen, or null when the tutorial is closed. */
  const [tutorial, setTutorial] = useState<number | null>(null);
  const settings = useAppSettings({ refreshKey, setToast });
  const {
    places,
    setPlaces,
    sources,
    setSources,
    shells,
    setShells,
    pinned,
    setPinned,
    theme,
    setTheme,
    showHidden,
    setShowHidden,
    sidebarWidth,
    setSidebarWidth,
    textSize,
    setTextSize,
    iconSize,
    setIconSize,
    profiles,
    setProfiles,
    integrate,
    setIntegrate,
    restoreTabs,
    setRestoreTabs,
    keepReady,
    setKeepReady,
  } = settings;
  const [showSettings, setShowSettings] = useState(false);
  /** Tab whose name is being typed. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | null)[] } | null>(null);
  const tabs = useTabs({ home, setHome, shells, setShells, setSources, setPlaces, setToast, restoreTabs });
  const {
    groups,
    setGroups,
    focusedGroup,
    setFocusedGroup,
    split,
    setSplit,
    locations,
    setLocations,
    navRequests,
    setNavRequests,
    setBases,
    termInfo,
    setTermInfo,
    waiting,
    ready,
    group,
    focusedPane,
    updateGroup,
    addTab,
    openTab,
    openSplit,
    closePane,
    setLabel,
    requestClose,
    openProfile,
    openFromSidebar,
    currentLocation,
    tabTitle,
    tabTooltip,
    folderPaneFor,
    showTermFolder,
  } = tabs;

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const bumpRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Dropping dragged files on a folder: move them (or copy with Ctrl held).
  useEffect(() => {
    const drop = async (paths: string[], dest: string, copy: boolean) => {
      try {
        await api.pasteItems(paths, dest, !copy);
        bumpRefresh();
        setToast(
          `${copy ? "Copied" : "Moved"} ${paths.length === 1 ? `"${baseName(paths[0])}"` : `${paths.length} items`} to "${baseName(dest)}".`,
        );
      } catch (e) {
        setToast(errorText(e));
      }
    };
    setDropHandler((paths, dest, copy) => void drop(paths, dest, copy));
  }, [bumpRefresh]);

  // Once the first folder is up, fetch the terminal code in the background.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => loadTerminal().catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [ready]);

  const pin = useCallback(
    (path: string) => setPinned((p) => (p.some((x) => samePath(x, path)) ? p : [...p, path])),
    [setPinned],
  );

  const shared: Shared = useMemo(
    () => ({
      showHidden,
      refreshKey,
      clipboard,
      setClipboard,
      shells,
      toast: setToast,
      pin,
      bumpRefresh,
      openTab,
      openSplit,
      closePane,
      profiles,
      openProfile,
      textSize,
      iconSize,
      setTextSize,
      setIconSize,
    }),
    [
      showHidden,
      refreshKey,
      clipboard,
      shells,
      pin,
      bumpRefresh,
      openTab,
      openSplit,
      closePane,
      profiles,
      openProfile,
      textSize,
      iconSize,
      setTextSize,
      setIconSize,
    ],
  );

  /** Show a search result: a folder opens with its contents; a file is picked inside its folder. */
  const revealResult = (path: string, isDir: boolean) => {
    const folder = isDir ? path : (parentOf(path) ?? path);
    const base = parentOf(folder) ?? folder;
    openFromSidebar(base, folder, isDir ? undefined : path);
  };

  /** Open the practice folder in a new tab and show the tutorial card. */
  const startTutorial = async (reset = false) => {
    try {
      const path = await api.tutorialFolder(reset);
      if (reset) {
        bumpRefresh();
        if (focusedPane?.kind === "explorer")
          setNavRequests((r) => ({
            ...r,
            [focusedPane.id]: { seq: (r[focusedPane.id]?.seq ?? 0) + 1, base: path, path },
          }));
      } else {
        openTab({ kind: "explorer", base: path, path });
        setTutorial(0);
      }
    } catch (e) {
      setToast(errorText(e));
    }
  };

  /** Move the keyboard to the sidebar, keeping its place on the open folder. */
  const focusSidebar = () => {
    const bar = document.querySelector(".sidebar");
    (
      bar?.querySelector<HTMLElement>(".tree-row.active .side-item") ?? bar?.querySelector<HTMLElement>(".side-item")
    )?.focus();
  };

  /** Hand the keyboard to a tab group's visible pane (its terminal, or the file list). */
  const focusGroup = (id: string) => {
    setFocusedGroup(id);
    (document.activeElement as HTMLElement | null)?.blur?.();
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`[data-group="${id}"] .terminal-pane.focused .xterm-helper-textarea`)
        ?.focus(),
    );
  };

  /** F6 / Shift+F6: sidebar → top pane → bottom pane → sidebar. */
  const cycleFocus = (dir: 1 | -1) => {
    const zones = ["sidebar", ...groups.map((g) => g.id)];
    const inSidebar = !!document.activeElement?.closest(".sidebar");
    const at = inSidebar ? 0 : Math.max(1, zones.indexOf(group?.id ?? ""));
    const next = zones[(at + dir + zones.length) % zones.length];
    if (next === "sidebar") focusSidebar();
    else focusGroup(next);
  };

  const runShortcut = (s: Shortcut) => {
    setShowShortcuts(false);
    // Let the panel close and the keyboard return to the files, then press the keys.
    setTimeout(() => s.run && pressKeys(s.run), 30);
  };

  // App-wide shortcuts: tabs, focus, help, hidden files.
  const onKey = (e: KeyboardEvent) =>
    handleAppKey(e, {
      setTheme,
      setShowHidden,
      setTextSize,
      setIconSize,
      home,
      setShowShortcuts,
      setShowSearch,
      tutorial,
      setTutorial,
      termInfo,
      setRenaming,
      group,
      focusedPane,
      updateGroup,
      openTab,
      openSplit,
      requestClose,
      openFromSidebar,
      currentLocation,
      startTutorial,
      focusSidebar,
      cycleFocus,
    });
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    // Every action the handler starts deals with its own errors.
    const h = (e: KeyboardEvent) => void onKeyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const { tabMenu, newMenu } = tabMenus({
    shells,
    profiles,
    home,
    locations,
    termInfo,
    setGroups,
    setFocusedGroup,
    setShowSettings,
    setRenaming,
    addTab,
    closePane,
    setLabel,
    openProfile,
  });

  // Drag the bar between the top and bottom halves.
  const startSplitDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const area = (e.currentTarget as HTMLElement).parentElement!.parentElement!.getBoundingClientRect();
    document.body.classList.add("resizing-v");
    const move = (ev: MouseEvent) => setSplit(Math.max(0.15, Math.min(0.85, (ev.clientY - area.top) / area.height)));
    const up = () => {
      document.body.classList.remove("resizing-v");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const tabBar = (g: TabGroup) => (
    <TabBar
      tabs={g.tabs.map((t): TabInfo => ({
        id: t.id,
        title: tabTitle(t),
        tooltip: tabTooltip(t),
        shell: t.kind === "terminal" ? t.shell.kind : null,
        ssh: t.kind === "terminal" ? termInfo[t.id]?.ssh : false,
        color: t.color,
        pinned: t.pinned,
        renamed: !!t.alias,
      }))}
      active={g.active}
      renaming={renaming}
      onSelect={(id) => {
        setFocusedGroup(g.id);
        updateGroup(g.id, (x) => ({ ...x, active: id }));
      }}
      onClose={requestClose}
      onNew={() => {
        const loc = locations[g.active] ?? home;
        if (loc) addTab(g.id, { kind: "explorer", base: loc, path: loc });
      }}
      onNewMenu={(x, y) => setMenu({ x, y, items: newMenu(g) })}
      onMenu={(id, x, y) => {
        const t = g.tabs.find((tab) => tab.id === id);
        if (t) setMenu({ x, y, items: tabMenu(t) });
      }}
      onStartRename={setRenaming}
      onRename={(id, name) => {
        setRenaming(null);
        if (name != null) setLabel(id, { alias: name || undefined });
      }}
    />
  );

  const groupBody = (g: TabGroup) =>
    g.tabs.map((p) => {
      const visible = p.id === g.active;
      const active = visible && g.id === group?.id;
      const focus = () => g.id !== focusedGroup && setFocusedGroup(g.id);
      return (
        <div key={p.id} className="pane-slot" style={{ display: visible ? "flex" : "none" }}>
          {waiting.has(p.id) ? null : p.kind === "explorer" ? (
            <ExplorerPane
              paneId={p.id}
              start={{ base: p.base, path: p.path }}
              active={active}
              canClose={groups.length > 1 || g.tabs.length > 1}
              shared={shared}
              navRequest={navRequests[p.id] ?? null}
              onFocus={focus}
              onLocation={(loc, base) => {
                setLocations((l) => (l[p.id] === loc ? l : { ...l, [p.id]: loc }));
                setBases((b) => (b[p.id] === base ? b : { ...b, [p.id]: base }));
              }}
            />
          ) : (
            <Suspense fallback={null}>
              <TerminalPane
                shell={p.shell}
                cwd={p.cwd}
                title={tabTitle(p)}
                color={p.color}
                scheme={p.scheme}
                integrate={integrate}
                active={active}
                visible={visible}
                theme={theme}
                paneFolder={(() => {
                  const f = folderPaneFor(p.id);
                  return f ? (locations[f] ?? null) : null;
                })()}
                onShowFolder={(path) => showTermFolder(p.id, path)}
                onInfo={(info) => setTermInfo((m) => ({ ...m, [p.id]: info }))}
                onNewTab={(cwd) =>
                  addTab(g.id, { kind: "terminal", shell: p.shell, cwd, scheme: p.scheme, linkedPane: p.linkedPane })
                }
                onSplit={(cwd) =>
                  openSplit(p.id, { kind: "terminal", shell: p.shell, cwd, scheme: p.scheme, linkedPane: p.linkedPane })
                }
                toast={setToast}
                onFocus={focus}
                onClose={() => closePane(p.id)}
              />
            </Suspense>
          )}
        </div>
      );
    });

  return (
    <div className="app">
      <Sidebar
        places={places}
        cloud={sources.cloud}
        pinned={pinned}
        drives={sources.drives}
        linux={sources.linux}
        current={currentLocation ?? null}
        showHidden={showHidden}
        refreshKey={refreshKey}
        width={sidebarWidth}
        onOpen={openFromSidebar}
        shared={shared}
        onUnpin={(p) => setPinned((list) => list.filter((x) => !samePath(x, p)))}
        onResize={setSidebarWidth}
      />
      <main className="main">
        {groups.map((g, i) => (
          <div
            key={g.id}
            data-group={g.id}
            className={`group ${groups.length > 1 && g.id === focusedGroup ? "focused" : ""}`}
            style={{ flex: groups.length > 1 ? `${i === 0 ? split : 1 - split} 1 0` : "1 1 0" }}
          >
            <div className={`topbar ${i > 0 ? "lower" : ""}`}>
              {i > 0 && <div className="split-bar" onMouseDown={startSplitDrag} title="Drag to resize" />}
              <div className="topbar-row">
                {tabBar(g)}
                {i === 0 && (
                  <div className="topbar-tools">
                    <button
                      className="toggle icon"
                      onClick={() => setShowSearch(true)}
                      title="Search files and folders (Ctrl+Shift+F)"
                    >
                      <Search size={15} />
                    </button>
                    <button
                      className="toggle icon"
                      onClick={() => startTutorial()}
                      title="Tutorial: practice in a safe folder (Ctrl+Shift+H)"
                    >
                      <GraduationCap size={15} />
                    </button>
                    <button
                      className="toggle icon"
                      onClick={() => setShowSettings(true)}
                      title="Settings and terminal profiles"
                    >
                      <Settings size={15} />
                    </button>
                    <button
                      className="toggle icon"
                      onClick={() => setShowShortcuts(true)}
                      title="Keyboard shortcuts (Ctrl+K)"
                    >
                      <Keyboard size={15} />
                    </button>
                    <button
                      className={`toggle ${showHidden ? "on" : ""}`}
                      onClick={() => setShowHidden((v) => !v)}
                      title="Show hidden files (Ctrl+H)"
                    >
                      Hidden
                    </button>
                    <button
                      className="toggle"
                      onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
                      title="Switch theme"
                    >
                      {theme === "dark" ? "☾" : "☀"}
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="group-body">{groupBody(g)}</div>
          </div>
        ))}
      </main>
      {toast && <div className="toast">{toast}</div>}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      <Suspense fallback={null}>
        {showSettings && (
          <SettingsPanel
            shells={shells}
            profiles={profiles}
            onProfiles={setProfiles}
            integrate={integrate}
            onIntegrate={setIntegrate}
            restore={restoreTabs}
            onRestore={setRestoreTabs}
            keepReady={keepReady}
            onKeepReady={setKeepReady}
            onClose={() => setShowSettings(false)}
          />
        )}
        <ConfirmHost />
        {showSearch && (
          <SearchPanel
            folder={focusedPane?.kind === "explorer" ? (currentLocation ?? null) : home}
            showHidden={showHidden}
            onClose={() => setShowSearch(false)}
            onToast={setToast}
            onReveal={revealResult}
          />
        )}
        {showShortcuts && <ShortcutsPanel onClose={() => setShowShortcuts(false)} onRun={runShortcut} />}
      </Suspense>
      {tutorial != null && (
        <TutorialCard
          step={tutorial}
          onStep={setTutorial}
          onReset={() => startTutorial(true)}
          onClose={() => setTutorial(null)}
        />
      )}
    </div>
  );
}
