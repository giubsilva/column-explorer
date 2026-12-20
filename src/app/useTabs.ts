// The tabs: one row, or two when the screen is split. Opening, closing, naming and pinning
// tabs, the tab names on screen, restoring the tabs at start-up and saving them.
// Split out of App.tsx (step 5).
import { useCallback, useEffect, useEffectEvent, useState, type Dispatch, type SetStateAction } from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  NewPane,
  PaneModel,
  Place,
  ShellInfo,
  SidebarSources,
  TabGroup,
  TabLabel,
  TermProfile,
} from "../lib/types";
import type { TermInfo } from "../terminal/termTitle";
import { api, errorText } from "../lib/api";
import { stored } from "../lib/storage";
import { baseName, parentOf } from "../lib/paths";
import { markShown } from "../lib/perf";
import { claimSession, loadSession, saveSession } from "./session";
import { confirmCloseEditor } from "../editor/editorRegistry";

let nextId = 1;
// Ids stay unique across runs, since restored tabs keep theirs.
const runTag = Date.now().toString(36);
const newId = (prefix: string) => `${prefix}${runTag}_${nextId++}`;
const withId = (p: NewPane & TabLabel): PaneModel => ({ ...p, id: newId("p") });

/** Pinned tabs first, otherwise keeping their order. */
const pinnedFirst = (tabs: PaneModel[]) => [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)];

const lastSeg = (p: string) => baseName(p).replace(/\\$/, "") || p;

export interface TabOptions {
  /** Home: the first Quick access folder. Set at start-up. */
  home: string | null;
  setHome: (path: string) => void;
  shells: ShellInfo[];
  setShells: (shells: ShellInfo[]) => void;
  setSources: (sources: SidebarSources) => void;
  setPlaces: (places: Place[]) => void;
  setToast: Dispatch<SetStateAction<string | null>>;
  /** Settings: reopen the tabs at the next start. */
  restoreTabs: boolean;
}

export function useTabs(o: TabOptions) {
  const { home, setHome, shells, setShells, setSources, setPlaces, setToast, restoreTabs } = o;

  /** One tab row, or two when the screen is split top/bottom. */
  const [groups, setGroups] = useState<TabGroup[]>([]);
  const [focusedGroup, setFocusedGroup] = useState("");
  const [split, setSplit] = useState(0.5);
  /** Folder shown by each explorer pane, for tab titles and the sidebar highlight. */
  const [locations, setLocations] = useState<Record<string, string>>({});
  const [navRequests, setNavRequests] = useState<
    Record<string, { seq: number; base: string; path: string; select?: string; rename?: boolean }>
  >({});

  /** First column of each explorer pane (saved with the session). */
  const [bases, setBases] = useState<Record<string, string>>({});
  /** What each terminal's title says: running command or folder. */
  const [termInfo, setTermInfo] = useState<Record<string, TermInfo>>({});

  /**
   * Restored tabs that haven't started yet. Folder tabs load when first shown; terminals
   * start one at a time in the background (the tabs on screen go first).
   */
  const [waiting, setWaiting] = useState<Set<string>>(() => new Set());
  /** Finished restoring (or starting fresh): saving the session may begin. */
  const [ready, setReady] = useState(false);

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
    // The setters come from useState in App, so they never change: this still runs once.
  }, [setHome, setPlaces, setShells, setSources, setToast]);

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

  // A folder opened from outside while the app runs (Win+E, "Open in Column Explorer"):
  // a new tab here. And the hidden window shown again: time it for Settings.
  const openFromOutside = useEffectEvent((path: string) => openTab({ kind: "explorer", base: path, path }));
  useEffect(() => {
    const offs = [
      listen<string>("open-path", (ev) => openFromOutside(ev.payload)),
      listen("app-shown", () => markShown()),
    ];
    return () => offs.forEach((o) => void o.then((f) => f()));
  }, []);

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

  const removePane = useCallback(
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

  /** Every way to close a tab comes here. An editor with unsaved changes asks first. */
  const closePane = useCallback(
    (paneId: string) => void confirmCloseEditor(paneId).then((ok) => ok && removePane(paneId)),
    [removePane],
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
    [shells, openSplit, openTab, setToast],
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

  /** A tab's name: the user's name if they gave one, otherwise the folder or running command. */
  const tabTitle = (p: PaneModel) => {
    if (p.alias) return p.alias;
    if (p.kind === "editor") return baseName(p.path);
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
      : p.kind === "editor"
        ? p.path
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

  // Restored tabs: start each one when it's first shown. This runs during render, not in an
  // effect, so a tab that is shown never draws one empty frame first. It stops once `shown` is empty.
  const shown = waiting.size ? groups.map((g) => g.active).filter((id) => waiting.has(id)) : [];
  if (shown.length)
    setWaiting((w) => {
      const n = new Set(w);
      shown.forEach((id) => n.delete(id));
      return n;
    });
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
  const saveNow = useEffectEvent(() => {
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
            : t.kind === "terminal"
              ? { ...t, cwd: termInfo[t.id]?.cwd ?? t.cwd }
              : t,
        ),
      })),
    });
  });
  useEffect(() => {
    const t = setTimeout(() => saveNow(), 1000);
    return () => clearTimeout(t);
  }, [groups, focusedGroup, split, locations, bases, termInfo, ready, restoreTabs]);
  useEffect(() => {
    const save = () => saveNow();
    window.addEventListener("beforeunload", save);
    return () => window.removeEventListener("beforeunload", save);
  }, []);

  return {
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
  };
}

/** Everything useTabs gives back, for components that work with the tabs. */
export type Tabs = ReturnType<typeof useTabs>;
