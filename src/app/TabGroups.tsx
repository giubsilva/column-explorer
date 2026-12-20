// The tab area: one tab group, or two when the screen is split. Each group has its tab bar
// and its panes; the lower group has a bar to drag the split. Split out of App.tsx (step 5).
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { PaneModel, TabGroup } from "../lib/types";
import type { Shared } from "../lib/shared";
import type { MenuItem } from "../ui/ContextMenu";
import { TabBar, type TabInfo } from "./TabBar";
import { TabGroupBody } from "./TabGroupBody";
import type { Tabs } from "./useTabs";
import type { AppSettings } from "./useAppSettings";
import { useDirtyTabs } from "../editor/editorRegistry";

interface Props {
  tabs: Tabs;
  settings: AppSettings;
  shared: Shared;
  home: string | null;
  /** Tab whose name is being typed. */
  renaming: string | null;
  setRenaming: (tabId: string | null) => void;
  showMenu: (x: number, y: number, items: (MenuItem | null)[]) => void;
  tabMenu: (p: PaneModel) => (MenuItem | null)[];
  newMenu: (g: TabGroup) => (MenuItem | null)[];
  setToast: Dispatch<SetStateAction<string | null>>;
  /** An editor tab's "Show in folder". */
  showInFolder: (path: string) => void;
  /** The buttons at the right of the top tab row. */
  tools: ReactNode;
}

export function TabGroups(p: Props) {
  const { groups, focusedGroup, setFocusedGroup, split, setSplit, locations, termInfo, group } = p.tabs;
  const { updateGroup, addTab, requestClose, setLabel, tabTitle, tabTooltip } = p.tabs;
  const { renaming, setRenaming, home } = p;
  const dirty = useDirtyTabs();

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
        editor: t.kind === "editor",
        dirty: dirty.has(t.id),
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
      onNewMenu={(x, y) => p.showMenu(x, y, p.newMenu(g))}
      onMenu={(id, x, y) => {
        const t = g.tabs.find((tab) => tab.id === id);
        if (t) p.showMenu(x, y, p.tabMenu(t));
      }}
      onStartRename={setRenaming}
      onRename={(id, name) => {
        setRenaming(null);
        if (name != null) setLabel(id, { alias: name || undefined });
      }}
    />
  );

  return (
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
              {i === 0 && p.tools}
            </div>
          </div>
          <div className="group-body">
            <TabGroupBody
              group={g}
              activeGroupId={group?.id}
              focusedGroup={focusedGroup}
              canClose={groups.length > 1 || g.tabs.length > 1}
              setFocusedGroup={setFocusedGroup}
              waiting={p.tabs.waiting}
              shared={p.shared}
              navRequests={p.tabs.navRequests}
              locations={locations}
              setLocations={p.tabs.setLocations}
              setBases={p.tabs.setBases}
              setTermInfo={p.tabs.setTermInfo}
              tabTitle={tabTitle}
              folderPaneFor={p.tabs.folderPaneFor}
              showTermFolder={p.tabs.showTermFolder}
              integrate={p.settings.integrate}
              theme={p.settings.theme}
              addTab={addTab}
              openSplit={p.tabs.openSplit}
              closePane={p.tabs.closePane}
              setToast={p.setToast}
              showInFolder={p.showInFolder}
            />
          </div>
        </div>
      ))}
    </main>
  );
}
