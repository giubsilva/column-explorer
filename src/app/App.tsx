import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  FileClipboard,
  NewPane,
  PaneModel,
  Place,
  ShellInfo,
  SidebarSources,
  TabColor,
  TabGroup,
  TabLabel,
  TermProfile,
} from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { APPS, baseName, parentOf, samePath } from "../lib/paths";
import { setDropHandler } from "../lib/dnd";
import { Sidebar } from "../sidebar/Sidebar";
import { TabBar, TAB_COLORS, type TabInfo } from "./TabBar";
import { ContextMenu, type MenuItem } from "../ui/ContextMenu";
import { claimSession, loadSession, saveSession } from "./session";
import { markShown } from "../lib/perf";
import { SCHEMES } from "../terminal/terminalSchemes";
import type { TermInfo } from "../terminal/termTitle";
import { ExplorerPane } from "../explorer/ExplorerPane";
import { TutorialCard, TUTORIAL_STEPS } from "./TutorialCard";
import { pressKeys, type Shortcut } from "./shortcuts";
import {
  Eraser,
  Folder,
  GraduationCap,
  Keyboard,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Search,
  Settings,
  SquareTerminal,
  X,
} from "lucide-react";
import { applySizes, DEFAULT_ICON, DEFAULT_TEXT, ICON_SIZES, stepSize, TEXT_SIZES } from "../lib/sizes";
import { ConfirmHost } from "../ui/ConfirmDialog";

// Loaded when first needed, so the first folder shows sooner. The terminal (xterm) is
// the largest; it's fetched in the background once the first folder is on screen.
const loadTerminal = () => import("../terminal/TerminalPane");
const TerminalPane = lazy(() => loadTerminal().then((m) => ({ default: m.TerminalPane })));
const SettingsPanel = lazy(() => import("../settings/SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const SearchPanel = lazy(() => import("../search/SearchPanel").then((m) => ({ default: m.SearchPanel })));
const ShortcutsPanel = lazy(() => import("./ShortcutsPanel").then((m) => ({ default: m.ShortcutsPanel })));

type Theme = "light" | "dark";

function stored<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}

const systemTheme: Theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
let nextId = 1;
// Ids stay unique across runs, since restored tabs keep theirs.
const runTag = Date.now().toString(36);
const newId = (prefix: string) => `${prefix}${runTag}_${nextId++}`;
const withId = (p: NewPane & TabLabel): PaneModel => ({ ...p, id: newId("p") });

/** Pinned tabs first, otherwise keeping their order. */
const pinnedFirst = (tabs: PaneModel[]) => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];

const lastSeg = (p: string) => baseName(p).replace(/\\$/, "") || p;

export default function App() {
  // The sidebar and terminal lists from last time are drawn at once, then refreshed.
  const [places, setPlaces] = useState<Place[]>(() => stored("cache.places", []));
  const [sources, setSources] = useState<SidebarSources>(() =>
    stored("cache.sources", { cloud: [], drives: [], linux: [] }),
  );
  const [shells, setShells] = useState<ShellInfo[]>(() => stored("cache.shells", []));
  const [pinned, setPinned] = useState<string[]>(() => stored("pinned", []));
  const [theme, setTheme] = useState<Theme>(() => stored("theme", systemTheme));
  const [showHidden, setShowHidden] = useState<boolean>(() => stored("showHidden", false));
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => stored("sidebarWidth", 250));
  const [textSize, setTextSize] = useState<number>(() => stored("textSize", DEFAULT_TEXT));
  const [iconSize, setIconSize] = useState<number>(() => stored("iconSize", DEFAULT_ICON));
  const [refreshKey, setRefreshKey] = useState(0);
  const [clipboard, setClipboard] = useState<FileClipboard | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [home, setHome] = useState<string | null>(null);
  /** One tab row, or two when the screen is split top/bottom. */
  const [groups, setGroups] = useState<TabGroup[]>([]);
  const [focusedGroup, setFocusedGroup] = useState("");
  const [split, setSplit] = useState(0.5);
  /** Folder shown by each explorer pane, for tab titles and the sidebar highlight. */
  const [locations, setLocations] = useState<Record<string, string>>({});
  const [navRequests, setNavRequests] = useState<
    Record<string, { seq: number; base: string; path: string; select?: string; rename?: boolean }>
  >({});
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  /** The tutorial step on screen, or null when the tutorial is closed. */
  const [tutorial, setTutorial] = useState<number | null>(null);
  /** First column of each explorer pane (saved with the session). */
  const [bases, setBases] = useState<Record<string, string>>({});
  /** What each terminal's title says: running command or folder. */
  const [termInfo, setTermInfo] = useState<Record<string, TermInfo>>({});
  const [profiles, setProfiles] = useState<TermProfile[]>(() => stored("profiles", []));
  const [integrate, setIntegrate] = useState<boolean>(() => stored("shellIntegration", true));
  const [restoreTabs, setRestoreTabs] = useState<boolean>(() => stored("restoreSession", true));
  const [showSettings, setShowSettings] = useState(false);
  /** Settings → Start-up: start hidden at sign-in, tray icon, closing hides the window. */
  const [keepReady, setKeepReady] = useState<boolean>(() => stored("keepReady", false));
  /** Tab whose name is being typed. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | null)[] } | null>(null);
  /**
   * Restored tabs that haven't started yet. Folder tabs load when first shown; terminals
   * start one at a time in the background (the tabs on screen go first).
   */
  const [waiting, setWaiting] = useState<Set<string>>(() => new Set());
  /** Finished restoring (or starting fresh): saving the session may begin. */
  const [ready, setReady] = useState(false);

  useEffect(() => localStorage.setItem("pinned", JSON.stringify(pinned)), [pinned]);
  useEffect(() => localStorage.setItem("profiles", JSON.stringify(profiles)), [profiles]);
  useEffect(() => localStorage.setItem("shellIntegration", JSON.stringify(integrate)), [integrate]);
  useEffect(() => localStorage.setItem("restoreSession", JSON.stringify(restoreTabs)), [restoreTabs]);
  useEffect(() => localStorage.setItem("showHidden", JSON.stringify(showHidden)), [showHidden]);
  useEffect(() => localStorage.setItem("sidebarWidth", JSON.stringify(sidebarWidth)), [sidebarWidth]);
  useLayoutEffect(() => {
    localStorage.setItem("textSize", JSON.stringify(textSize));
    localStorage.setItem("iconSize", JSON.stringify(iconSize));
    applySizes(textSize, iconSize);
  }, [textSize, iconSize]);
  useEffect(() => {
    localStorage.setItem("theme", JSON.stringify(theme));
    document.documentElement.dataset.theme = theme;
  }, [theme]);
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

  // Drives in the sidebar: again when one is plugged in or removed, after changes made in
  // the app, and every minute (for the free space shown under each drive).
  useEffect(() => {
    const refresh = () =>
      api
        .sidebarSources()
        .then(setSources)
        .catch(() => {});
    // refresh never fails: it ignores a failed read and keeps the drives it has.
    if (refreshKey) void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    const off = listen("drives-changed", () => void refresh());
    return () => {
      clearInterval(timer);
      void off.then((f) => f());
    };
  }, [refreshKey]);

  // Once the first folder is up, fetch the terminal code in the background.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => loadTerminal().catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [ready]);

  // Apply the saved choice at every start (it also fixes the sign-in entry if the app moved).
  useEffect(() => {
    localStorage.setItem("keepReady", JSON.stringify(keepReady));
    api.setKeepReady(keepReady).catch((e) => setToast(errorText(e)));
  }, [keepReady]);

  // A folder opened from outside while the app runs (Win+E, "Open in Column Explorer"):
  // a new tab here. And the hidden window shown again: time it for Settings.
  const openTabRef = useRef<(path: string) => void>(() => {});
  useEffect(() => {
    const offs = [
      listen<string>("open-path", (ev) => openTabRef.current(ev.payload)),
      listen("app-shown", () => markShown()),
    ];
    return () => offs.forEach((o) => void o.then((f) => f()));
  }, []);

  // Remember the lists for the next start.
  useEffect(() => localStorage.setItem("cache.places", JSON.stringify(places)), [places]);
  useEffect(() => localStorage.setItem("cache.sources", JSON.stringify(sources)), [sources]);
  useEffect(() => localStorage.setItem("cache.shells", JSON.stringify(shells)), [shells]);

  // First launch: open the folder given on the command line, or Home. Only the start
  // folder is waited for; drives, cloud folders and shells fill in as they arrive (a
  // sleeping USB or network drive must not hold up the first folder).
  useEffect(() => {
    api
      .sidebarSources()
      .then(setSources)
      .catch(() => {});
    api
      .listShells()
      .then((sh) => {
        setShells(sh);
        // Restored terminals: use this PC's current shell details.
        setGroups((gs) =>
          gs.map((g) => ({
            ...g,
            tabs: g.tabs.map((t) =>
              t.kind === "terminal" ? { ...t, shell: sh.find((x) => x.id === t.shell.id) ?? t.shell } : t,
            ),
          })),
        );
      })
      .catch(() => {});
    const urlPath = new URLSearchParams(window.location.search).get("path");
    Promise.all([api.quickAccess(), urlPath ? Promise.resolve(urlPath) : api.initialPath()])
      .then(([q, start]) => {
        setPlaces(q);
        const h = q[0]?.path ?? "C:\\";
        setHome(h);
        // A window opened with "Open in new window" starts with just that folder.
        const cachedShells = stored<ShellInfo[]>("cache.shells", []);
        const saved =
          !urlPath && claimSession() && stored("restoreSession", true)
            ? loadSession(cachedShells.length ? cachedShells : null)
            : null;
        if (saved) {
          const gs = saved.groups;
          // Opened with a folder (Win+E, "Open in Column Explorer"): add it as a new tab.
          if (start) {
            const pane = withId({ kind: "explorer", base: start, path: start });
            const f = gs.find((g) => g.id === saved.focused) ?? gs[0];
            f.tabs = [...f.tabs, pane];
            f.active = pane.id;
          }
          const shown = new Set(gs.map((g) => g.active));
          setWaiting(new Set(gs.flatMap((g) => g.tabs.map((t) => t.id)).filter((id) => !shown.has(id))));
          setLocations(
            Object.fromEntries(
              gs.flatMap((g) => g.tabs.flatMap((t) => (t.kind === "explorer" ? [[t.id, t.path]] : []))),
            ),
          );
          setGroups(gs);
          setFocusedGroup(saved.focused);
          setSplit(saved.split);
        } else {
          const first = start ?? h;
          const pane = withId({ kind: "explorer", base: first, path: first });
          const g = { id: newId("g"), tabs: [pane], active: pane.id };
          setGroups([g]);
          setFocusedGroup(g.id);
        }
        setReady(true);
      })
      .catch((e) => setToast(errorText(e)));
  }, []);

  const group = groups.find((g) => g.id === focusedGroup) ?? groups[0];
  const focusedPane = group?.tabs.find((p) => p.id === group.active);

  const updateGroup = (id: string, fn: (g: TabGroup) => TabGroup) =>
    setGroups((gs) => gs.map((g) => (g.id === id ? fn(g) : g)));

  const addTab = useCallback((groupId: string, pane: NewPane & TabLabel) => {
    const model = withId(pane);
    setGroups((gs) => gs.map((g) => (g.id === groupId ? { ...g, tabs: [...g.tabs, model], active: model.id } : g)));
    setFocusedGroup(groupId);
  }, []);

  const openTab = useCallback((pane: NewPane & TabLabel) => group && addTab(group.id, pane), [group, addTab]);
  openTabRef.current = (path) => openTab({ kind: "explorer", base: path, path });

  /** Show `pane` in the other half of the screen, splitting it first if needed. */
  const openSplit = useCallback((fromPaneId: string, pane: NewPane & TabLabel) => {
    const model = withId(pane);
    setGroups((gs) => {
      if (gs.length === 1) {
        const g = { id: newId("g"), tabs: [model], active: model.id };
        setFocusedGroup(g.id);
        return [...gs, g];
      }
      const other = gs.find((g) => !g.tabs.some((t) => t.id === fromPaneId)) ?? gs[1];
      setFocusedGroup(other.id);
      return gs.map((g) => (g.id === other.id ? { ...g, tabs: [...g.tabs, model], active: model.id } : g));
    });
  }, []);

  const closePane = useCallback(
    (paneId: string) => {
      setGroups((gs) => {
        const owner = gs.find((g) => g.tabs.some((t) => t.id === paneId));
        if (!owner) return gs;
        const i = owner.tabs.findIndex((t) => t.id === paneId);
        const tabs = owner.tabs.filter((t) => t.id !== paneId);
        if (!tabs.length) {
          if (gs.length > 1) {
            const rest = gs.filter((g) => g.id !== owner.id);
            setFocusedGroup(rest[0].id);
            return rest;
          }
          if (!home) return gs;
          const pane = withId({ kind: "explorer", base: home, path: home });
          return [{ ...owner, tabs: [pane], active: pane.id }];
        }
        const active = owner.active === paneId ? tabs[Math.max(0, i - 1)].id : owner.active;
        return gs.map((g) => (g.id === owner.id ? { ...g, tabs, active } : g));
      });
    },
    [home],
  );

  /** Change what the user set on a tab (name, colour, pinned). */
  const setLabel = useCallback((paneId: string, change: TabLabel) => {
    setGroups((gs) =>
      gs.map((g) => {
        if (!g.tabs.some((t) => t.id === paneId)) return g;
        const tabs = g.tabs.map((t) => (t.id === paneId ? { ...t, ...change } : t));
        return { ...g, tabs: "pinned" in change ? pinnedFirst(tabs) : tabs };
      }),
    );
  }, []);

  /** Ctrl+W, middle-click, the tab's ×: pinned tabs stay open. */
  const requestClose = (paneId: string) => {
    const t = groups.flatMap((g) => g.tabs).find((x) => x.id === paneId);
    if (t?.pinned) return setToast("This tab is pinned. Unpin it first, or use Close tab in its right-click menu.");
    closePane(paneId);
  };

  /** Open a terminal from a saved profile. */
  const openProfile = useCallback(
    (pr: TermProfile, cwd: string, fromPaneId: string, inSplit: boolean) => {
      const sh = shells.find((s) => s.id === pr.shell);
      if (!sh) return setToast(`"${pr.name}" uses a shell that isn't on this PC (${pr.shell}).`);
      const pane: NewPane & TabLabel = {
        kind: "terminal",
        shell: sh,
        cwd: pr.cwd.trim() || cwd,
        profileId: pr.id,
        scheme: pr.scheme,
        linkedPane: fromPaneId || undefined,
        alias: pr.name.trim() || undefined,
        color: pr.color,
      };
      if (inSplit && fromPaneId) openSplit(fromPaneId, pane);
      else openTab(pane);
    },
    [shells, openSplit, openTab],
  );

  const pin = useCallback(
    (path: string) => setPinned((p) => (p.some((x) => samePath(x, path)) ? p : [...p, path])),
    [],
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
    ],
  );

  /** Sidebar click: show it in the focused explorer tab (or a new tab if a terminal has focus). */
  /** `select` an item in the folder once it shows; `rename` then starts renaming it (a new folder). */
  const openFromSidebar = (rootPath: string, path: string, select?: string, rename?: boolean) => {
    if (!group) return;
    if (focusedPane?.kind !== "explorer") return openTab({ kind: "explorer", base: rootPath, path });
    const id = focusedPane.id;
    setNavRequests((r) => ({ ...r, [id]: { seq: (r[id]?.seq ?? 0) + 1, base: rootPath, path, select, rename } }));
  };

  const currentLocation = focusedPane ? locations[focusedPane.id] : undefined;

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
  const onKey = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    const target = e.target as HTMLElement;
    const inTerminal = !!target.closest?.(".xterm");
    const typing = target.tagName === "INPUT" || target.tagName === "TEXTAREA";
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
  };
  const onKeyRef = useRef(onKey);
  onKeyRef.current = onKey;
  useEffect(() => {
    // Every action the handler starts deals with its own errors.
    const h = (e: KeyboardEvent) => void onKeyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /** A tab's name: the user's name if they gave one, otherwise the folder or running command. */
  const tabTitle = (p: PaneModel) => {
    if (p.alias) return p.alias;
    if (p.kind === "terminal") {
      const info = termInfo[p.id];
      return info?.label || lastSeg(info?.cwd ?? p.cwd) || p.shell.label;
    }
    const loc = locations[p.id];
    return loc ? lastSeg(loc) : "…";
  };
  const tabTooltip = (p: PaneModel) =>
    p.kind === "terminal"
      ? `${p.shell.label}${termInfo[p.id]?.label ? ` · ${termInfo[p.id].label}` : ""}\n${termInfo[p.id]?.cwd ?? p.cwd}`
      : (locations[p.id] ?? p.path);

  /** The folder pane a terminal's "Show folder" / "cd here" works with: the one on screen in the other half, else the one it was opened from. */
  const folderPaneFor = (termId: string): string | null => {
    const own = groups.find((g) => g.tabs.some((t) => t.id === termId));
    for (const g of groups) {
      if (g === own) continue;
      const vis = g.tabs.find((t) => t.id === g.active);
      if (vis?.kind === "explorer") return vis.id;
    }
    const term = own?.tabs.find((t) => t.id === termId);
    const linked = term?.kind === "terminal" ? term.linkedPane : undefined;
    return linked && groups.some((g) => g.tabs.some((t) => t.id === linked && t.kind === "explorer")) ? linked : null;
  };

  const showTermFolder = (termId: string, path: string) => {
    const target = folderPaneFor(termId);
    if (!target) return openSplit(termId, { kind: "explorer", base: parentOf(path) ?? path, path });
    const b = bases[target];
    const base = b && path.toLowerCase().startsWith(b.toLowerCase()) ? b : (parentOf(path) ?? path);
    setNavRequests((r) => ({ ...r, [target]: { seq: (r[target]?.seq ?? 0) + 1, base, path } }));
    setGroups((gs) => gs.map((g) => (g.tabs.some((t) => t.id === target) ? { ...g, active: target } : g)));
  };

  // Restored tabs: start each one when it's first shown...
  useEffect(() => {
    if (!waiting.size) return;
    const shown = groups.map((g) => g.active).filter((id) => waiting.has(id));
    if (shown.length)
      setWaiting((w) => {
        const n = new Set(w);
        shown.forEach((id) => n.delete(id));
        return n;
      });
  }, [groups, waiting]);
  // ...and start the restored terminals in the background, one at a time.
  useEffect(() => {
    const next = groups.flatMap((g) => g.tabs).find((t) => t.kind === "terminal" && waiting.has(t.id));
    if (!next) return;
    const timer = setTimeout(
      () =>
        setWaiting((w) => {
          const n = new Set(w);
          n.delete(next.id);
          return n;
        }),
      900,
    );
    return () => clearTimeout(timer);
  }, [groups, waiting]);

  // Remember the tabs, split and names (at most once a second, and when the window closes).
  const sessionRef = useRef<() => void>(() => {});
  sessionRef.current = () => {
    if (!ready || !groups.length) return;
    if (!restoreTabs) return localStorage.removeItem("session");
    saveSession({
      focused: focusedGroup,
      split,
      groups: groups.map((g) => ({
        ...g,
        tabs: g.tabs.map((t) =>
          t.kind === "explorer"
            ? { ...t, path: locations[t.id] ?? t.path, base: bases[t.id] ?? t.base }
            : { ...t, cwd: termInfo[t.id]?.cwd ?? t.cwd },
        ),
      })),
    });
  };
  useEffect(() => {
    const t = setTimeout(() => sessionRef.current(), 1000);
    return () => clearTimeout(t);
  }, [groups, focusedGroup, split, locations, bases, termInfo, ready, restoreTabs]);
  useEffect(() => {
    const save = () => sessionRef.current();
    window.addEventListener("beforeunload", save);
    return () => window.removeEventListener("beforeunload", save);
  }, []);

  const tabMenu = (p: PaneModel): (MenuItem | null)[] => [
    { label: "Rename tab", icon: Pencil, shortcut: "Shift+F2", action: () => setRenaming(p.id) },
    ...(p.alias
      ? [{ label: "Use automatic name", icon: Eraser, action: () => setLabel(p.id, { alias: undefined }) }]
      : []),
    {
      label: "Tab colour",
      icon: Palette,
      children: [
        { label: "None", checked: !p.color, action: () => setLabel(p.id, { color: undefined }) },
        ...(Object.keys(TAB_COLORS) as TabColor[]).map((c) => ({
          label: c[0].toUpperCase() + c.slice(1),
          checked: p.color === c,
          action: () => setLabel(p.id, { color: c }),
        })),
      ],
    },
    ...(p.kind === "terminal"
      ? [
          {
            label: "Colour scheme",
            icon: SquareTerminal,
            children: SCHEMES.map((sc) => ({
              label: sc.label,
              checked: (p.scheme ?? "") === sc.id,
              action: () =>
                setGroups((gs) =>
                  gs.map((g) => ({ ...g, tabs: g.tabs.map((t) => (t.id === p.id ? { ...t, scheme: sc.id } : t)) })),
                ),
            })),
          },
        ]
      : []),
    p.pinned
      ? { label: "Unpin tab", icon: PinOff, action: () => setLabel(p.id, { pinned: false }) }
      : { label: "Pin tab", icon: Pin, action: () => setLabel(p.id, { pinned: true }) },
    null,
    { label: "Close tab", icon: X, action: () => closePane(p.id) },
  ];

  const newMenu = (g: TabGroup): (MenuItem | null)[] => {
    const at = g.tabs.find((t) => t.id === g.active);
    const cwd =
      (at?.kind === "explorer"
        ? locations[at.id]
        : at?.kind === "terminal"
          ? (termInfo[at.id]?.cwd ?? at.cwd)
          : null) ??
      home ??
      "C:\\";
    const from = at?.kind === "explorer" ? at.id : "";
    return [
      {
        label: "Folder tab",
        icon: Folder,
        shortcut: "Ctrl+T",
        action: () => addTab(g.id, { kind: "explorer", base: cwd, path: cwd }),
      },
      null,
      ...shells.map((s) => ({
        label: s.label,
        icon: SquareTerminal,
        action: () => addTab(g.id, { kind: "terminal", shell: s, cwd, linkedPane: from || undefined }),
      })),
      ...(profiles.length ? [null] : []),
      ...profiles.map((pr) => ({
        label: pr.name || "(unnamed profile)",
        icon: SquareTerminal,
        action: () => {
          setFocusedGroup(g.id);
          openProfile(pr, cwd, from, false);
        },
      })),
      null,
      { label: "Settings and profiles…", icon: Settings, action: () => setShowSettings(true) },
    ];
  };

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
