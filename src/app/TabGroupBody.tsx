// The panes of one tab group: a folder pane, a terminal or an editor for each tab, only the active one shown.
// Split out of App.tsx (step 5).
import { lazy, Suspense, type Dispatch, type SetStateAction } from "react";
import type { NewPane, PaneModel, TabGroup, TabLabel } from "../lib/types";
import type { Shared } from "../lib/shared";
import type { TermInfo } from "../terminal/termTitle";
import type { NavRequest } from "../explorer/usePaneNavigation";
import { ExplorerPane } from "../explorer/ExplorerPane";
import type { Theme } from "./useAppSettings";

// Loaded when first needed, so the first folder shows sooner. The terminal (xterm) is the
// largest part; App fetches it in the background once the first folder is on screen.
export const loadTerminal = () => import("../terminal/TerminalPane");
const TerminalPane = lazy(() => loadTerminal().then((m) => ({ default: m.TerminalPane })));
// The editor (CodeMirror) loads only when the first editor tab opens (decision 0014).
const EditorPane = lazy(() => import("../editor/EditorPane").then((m) => ({ default: m.EditorPane })));

interface Props {
  group: TabGroup;
  /** The group that has the keyboard (the first group when none is set). */
  activeGroupId: string | undefined;
  /** The focused group as stored; a click on another group focuses that one. */
  focusedGroup: string;
  /** More than one tab in the window: each folder pane can be closed (groups > 1 or tabs > 1). */
  canClose: boolean;
  setFocusedGroup: (id: string) => void;
  /** Restored tabs that have not started yet. */
  waiting: Set<string>;
  shared: Shared;
  navRequests: Record<string, NavRequest>;
  locations: Record<string, string>;
  setLocations: Dispatch<SetStateAction<Record<string, string>>>;
  setBases: Dispatch<SetStateAction<Record<string, string>>>;
  setTermInfo: Dispatch<SetStateAction<Record<string, TermInfo>>>;
  tabTitle: (p: PaneModel) => string;
  folderPaneFor: (termId: string) => string | null;
  showTermFolder: (termId: string, path: string) => void;
  integrate: boolean;
  theme: Theme;
  addTab: (groupId: string, pane: NewPane & TabLabel) => void;
  openSplit: (fromPaneId: string, pane: NewPane & TabLabel) => void;
  closePane: (paneId: string) => void;
  setToast: Dispatch<SetStateAction<string | null>>;
  /** An editor tab's "Show in folder". */
  showInFolder: (path: string) => void;
}

export function TabGroupBody(props: Props) {
  const { group: g, activeGroupId, focusedGroup, canClose, setFocusedGroup, waiting, shared, navRequests } = props;
  const { locations } = props;
  const { setLocations, setBases, setTermInfo, tabTitle, folderPaneFor, showTermFolder, integrate, theme } = props;
  const { addTab, openSplit, closePane, setToast, showInFolder } = props;
  return (
    <>
      {g.tabs.map((p) => {
        const visible = p.id === g.active;
        const active = visible && g.id === activeGroupId;
        const focus = () => g.id !== focusedGroup && setFocusedGroup(g.id);
        return (
          <div key={p.id} className="pane-slot" style={{ display: visible ? "flex" : "none" }}>
            {waiting.has(p.id) ? null : p.kind === "explorer" ? (
              <ExplorerPane
                paneId={p.id}
                start={{ base: p.base, path: p.path }}
                active={active}
                canClose={canClose}
                shared={shared}
                navRequest={navRequests[p.id] ?? null}
                onFocus={focus}
                onLocation={(loc, base) => {
                  setLocations((l) => (l[p.id] === loc ? l : { ...l, [p.id]: loc }));
                  setBases((b) => (b[p.id] === base ? b : { ...b, [p.id]: base }));
                }}
              />
            ) : p.kind === "editor" ? (
              <Suspense fallback={null}>
                <EditorPane
                  paneId={p.id}
                  path={p.path}
                  active={active}
                  toast={setToast}
                  onFocus={focus}
                  onShowInFolder={showInFolder}
                />
              </Suspense>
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
                    openSplit(p.id, {
                      kind: "terminal",
                      shell: p.shell,
                      cwd,
                      scheme: p.scheme,
                      linkedPane: p.linkedPane,
                    })
                  }
                  toast={setToast}
                  onFocus={focus}
                  onClose={() => closePane(p.id)}
                />
              </Suspense>
            )}
          </div>
        );
      })}
    </>
  );
}
