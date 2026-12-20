// Opening editor tabs (#4), and "Show in folder" from an editor tab.
import { useCallback } from "react";
import { parentOf, samePath } from "../lib/paths";
import type { Tabs } from "./useTabs";

export function useEditorTabs(tabs: Tabs) {
  const { groups, group, setGroups, setFocusedGroup, openTab, setNavRequests } = tabs;

  /** Show the file's editor tab if it is open; otherwise open one in the focused group. */
  const openEditor = useCallback(
    (path: string) => {
      for (const g of groups) {
        const t = g.tabs.find((x) => x.kind === "editor" && samePath(x.path, path));
        if (!t) continue;
        setGroups((gs) => gs.map((x) => (x.id === g.id ? { ...x, active: t.id } : x)));
        setFocusedGroup(g.id);
        return;
      }
      openTab({ kind: "editor", path });
    },
    [groups, setGroups, setFocusedGroup, openTab],
  );

  /** Select the file in a folder tab: one in the focused group first, then any. A new tab if there is none. */
  const showInFolder = (path: string) => {
    const folder = parentOf(path) ?? path;
    const target =
      group?.tabs.find((t) => t.kind === "explorer") ??
      groups.flatMap((g) => g.tabs).find((t) => t.kind === "explorer");
    const owner = target && groups.find((g) => g.tabs.some((t) => t.id === target.id));
    if (!target || !owner) return openTab({ kind: "explorer", base: folder, path: folder });
    const base = parentOf(folder) ?? folder;
    setNavRequests((r) => ({
      ...r,
      [target.id]: { seq: (r[target.id]?.seq ?? 0) + 1, base, path: folder, select: path },
    }));
    setGroups((gs) => gs.map((g) => (g.id === owner.id ? { ...g, active: target.id } : g)));
    setFocusedGroup(owner.id);
  };

  return { openEditor, showInFolder };
}
