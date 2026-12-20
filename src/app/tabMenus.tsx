// The tab menus: right-click on a tab, and the + menu for a new tab.
// Split out of App.tsx (step 5); the app passes in what the menus need.
import type { Dispatch, SetStateAction } from "react";
import type { NewPane, PaneModel, ShellInfo, TabColor, TabGroup, TabLabel, TermProfile } from "../lib/types";
import type { TermInfo } from "../terminal/termTitle";
import { SCHEMES } from "../terminal/terminalSchemes";
import type { MenuItem } from "../ui/ContextMenu";
import { parentOf } from "../lib/paths";
import { TAB_COLORS } from "./TabBar";
import { Eraser, Folder, Palette, Pencil, Pin, PinOff, Settings, SquareTerminal, X } from "lucide-react";

export interface TabMenuDeps {
  shells: ShellInfo[];
  profiles: TermProfile[];
  home: string | null;
  /** Folder shown by each explorer pane. */
  locations: Record<string, string>;
  termInfo: Record<string, TermInfo>;
  setGroups: Dispatch<SetStateAction<TabGroup[]>>;
  setFocusedGroup: (id: string) => void;
  setShowSettings: (show: boolean) => void;
  setRenaming: (tabId: string | null) => void;
  addTab: (groupId: string, pane: NewPane & TabLabel) => void;
  closePane: (paneId: string) => void;
  setLabel: (paneId: string, change: TabLabel) => void;
  openProfile: (profile: TermProfile, cwd: string, fromPane: string, inSplit: boolean) => void;
}

export function tabMenus(d: TabMenuDeps) {
  const { shells, profiles, home, locations, termInfo, setGroups, setFocusedGroup, setShowSettings } = d;
  const { setRenaming, addTab, closePane, setLabel, openProfile } = d;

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
          : at?.kind === "editor"
            ? parentOf(at.path)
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

  return { tabMenu, newMenu };
}
