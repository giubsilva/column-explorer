import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import type { FileClipboard } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { baseName, parentOf, samePath } from "../lib/paths";
import { setDropHandler } from "../lib/dnd";
import { focusActiveList } from "../lib/focus";
import { Sidebar } from "../sidebar/Sidebar";
import { ContextMenu, type MenuItem } from "../ui/ContextMenu";
import { TutorialCard } from "./TutorialCard";
import { pressKeys, type Shortcut } from "./shortcuts";
import { ConfirmHost } from "../ui/ConfirmDialog";
import { handleAppKey } from "./appKeys";
import { tabMenus } from "./tabMenus";
import { useTabs } from "./useTabs";
import { useEditorTabs } from "./useEditorTabs";
import { useCloseGuard } from "../editor/useCloseGuard";
import { useAppSettings } from "./useAppSettings";
import { loadTerminal } from "./TabGroupBody";
import { TabGroups } from "./TabGroups";
import { TopbarTools } from "./TopbarTools";
import { UpdateBar } from "../updates/UpdateBar";
import { useUpdates } from "../updates/useUpdates";
import { WhatsNewDialog } from "../updates/WhatsNewDialog";

// Loaded when first needed, so the first folder shows sooner (the terminal: see TabGroupBody).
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
  const updates = useUpdates();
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
    openTextInTab,
    setOpenTextInTab,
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
    setFocusedGroup,
    locations,
    setNavRequests,
    termInfo,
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
  } = tabs;
  const { openEditor, showInFolder } = useEditorTabs(tabs);
  useCloseGuard();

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
      openEditor,
      openTextInTab,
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
      openEditor,
      openTextInTab,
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
    requestAnimationFrame(() => {
      const group = document.querySelector(`[data-group="${id}"]`);
      const term = group?.querySelector<HTMLElement>(".terminal-pane.focused .xterm-helper-textarea");
      if (term) term.focus();
      else if (group) focusActiveList(group);
    });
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
  // An effect event always runs the latest handler, so the window listener never goes stale.
  const onKeyEvent = useEffectEvent(onKey);
  useEffect(() => {
    // Every action the handler starts deals with its own errors.
    const h = (e: KeyboardEvent) => void onKeyEvent(e);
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

  return (
    <div className="app">
      <div className="app-main">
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
        <TabGroups
          tabs={tabs}
          settings={settings}
          shared={shared}
          home={home}
          renaming={renaming}
          setRenaming={setRenaming}
          showMenu={(x, y, items) => setMenu({ x, y, items })}
          tabMenu={tabMenu}
          newMenu={newMenu}
          setToast={setToast}
          showInFolder={showInFolder}
          tools={
            <TopbarTools
              showHidden={showHidden}
              theme={theme}
              onSearch={() => setShowSearch(true)}
              onTutorial={() => void startTutorial()}
              onSettings={() => setShowSettings(true)}
              onShortcuts={() => setShowShortcuts(true)}
              onToggleHidden={() => setShowHidden((v) => !v)}
              onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
            />
          }
        />
      </div>
      <UpdateBar u={updates} />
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
            openTextInTab={openTextInTab}
            onOpenTextInTab={setOpenTextInTab}
            keepReady={keepReady}
            onKeepReady={setKeepReady}
            updates={updates}
            onClose={() => setShowSettings(false)}
          />
        )}
        {updates.notes && (
          <WhatsNewDialog
            notes={updates.notes}
            canInstall={updates.bar !== "updated" && updates.notes.version === updates.found?.version}
            onInstall={updates.install}
            onClose={updates.closeNotes}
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
