import { useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  Globe,
  Pin,
  Plus,
  SquareChevronRight,
  SquareTerminal,
  X,
} from "lucide-react";
import type { ShellInfo, TabColor } from "../lib/types";
import { PlaceIcon } from "../ui/FileIcon";
import { useTabScroll } from "./useTabScroll";

/** Accent colours a tab can have (top line and dot). */
export const TAB_COLORS: Record<TabColor, string> = {
  blue: "#3b82f6",
  green: "#22a55a",
  orange: "#f08a24",
  red: "#e5484d",
  purple: "#8b5cf6",
  yellow: "#e0b400",
};

/** Small icon for a terminal: PowerShell, Command Prompt, Linux, or a remote (ssh) session. */
export function ShellIcon({ kind, ssh, size = 15 }: { kind: ShellInfo["kind"]; ssh?: boolean; size?: number }) {
  if (ssh) return <Globe size={size} className="term-icon" />;
  if (kind === "linux")
    return (
      <span className="term-icon">
        <PlaceIcon kind="linux" />
      </span>
    );
  if (kind === "powershell") return <SquareChevronRight size={size} className="term-icon" />;
  return <SquareTerminal size={size} className="term-icon" />;
}

export interface TabInfo {
  id: string;
  title: string;
  /** Full name for the tooltip (path, or command). */
  tooltip: string;
  shell: ShellInfo["kind"] | null;
  ssh?: boolean;
  /** An editor tab (a text file). */
  editor?: boolean;
  /** An editor tab with unsaved changes: a dot before the close button. */
  dirty?: boolean;
  color?: TabColor;
  pinned?: boolean;
  /** The user typed this name, so shell title updates don't change it. */
  renamed?: boolean;
}

interface Props {
  tabs: TabInfo[];
  active: string;
  /** Tab whose name is being edited. */
  renaming: string | null;
  onSelect: (id: string) => void;
  /** Close by middle-click or the × button (pinned tabs refuse). */
  onClose: (id: string) => void;
  onNew: () => void;
  onNewMenu: (x: number, y: number) => void;
  onMenu: (id: string, x: number, y: number) => void;
  onStartRename: (id: string) => void;
  /** null: cancelled. "": back to the automatic name. */
  onRename: (id: string, name: string | null) => void;
}

function RenameBox({ initial, onDone }: { initial: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      ref={ref}
      className="tab-rename"
      aria-label="Tab name"
      defaultValue={initial}
      spellCheck={false}
      placeholder="Automatic name"
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value.trim());
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value.trim())}
    />
  );
}

export function TabBar(p: Props) {
  const list = useRef<HTMLDivElement>(null);
  const { can, scroll } = useTabScroll(list, p.active, p.tabs.length);
  const overflow = can.left || can.right;

  // Mouse aids only, so not in the Tab order and hidden from screen readers: Ctrl+Tab brings
  // the open tab into view. Mouse down keeps the focus where it is (a terminal, for example).
  const arrow = (dir: -1 | 1) => (
    <button
      className="tab-scroll"
      title={dir < 0 ? "Scroll tabs left" : "Scroll tabs right"}
      tabIndex={-1}
      aria-hidden
      disabled={dir < 0 ? !can.left : !can.right}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => scroll(dir)}
    >
      {dir < 0 ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
    </button>
  );

  return (
    <div className="tabbar">
      {overflow && arrow(-1)}
      {/* A tablist may own only tabs, so the new-tab buttons sit after it. */}
      <div className="tab-list" role="tablist" aria-label="Tabs" ref={list}>
        {p.tabs.map((t) => {
          const color = t.color ? TAB_COLORS[t.color] : undefined;
          return (
            <div
              key={t.id}
              // The label gives pinned tabs a name: they show no title. The tooltip becomes the
              // description. While the name is edited, the tab is not a tab: a tab's content is
              // hidden from screen readers, and the name box must be heard.
              {...(p.renaming !== t.id && {
                role: "tab",
                "aria-selected": t.id === p.active,
                "aria-label": t.dirty ? `${t.title}, unsaved changes` : t.title,
              })}
              className={`tab ${t.id === p.active ? "active" : ""} ${t.pinned ? "pinned" : ""} ${color ? "colored" : ""}`}
              style={color ? ({ "--tab-color": color } as React.CSSProperties) : undefined}
              title={`${t.tooltip}${t.dirty ? "\nUnsaved changes" : ""}${t.renamed ? "\n(renamed: right-click to reset)" : ""}${t.pinned ? "\nPinned" : ""}`}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  p.onClose(t.id);
                } else if (e.button === 0) p.onSelect(t.id);
              }}
              onDoubleClick={() => p.onStartRename(t.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                p.onSelect(t.id);
                p.onMenu(t.id, e.clientX, e.clientY);
              }}
            >
              <span className="tab-icon">
                {t.shell ? (
                  <ShellIcon kind={t.shell} ssh={t.ssh} size={14} />
                ) : t.editor ? (
                  <FileText size={14} />
                ) : (
                  <Folder size={14} />
                )}
                {color && <span className="tab-dot" />}
              </span>
              {p.renaming === t.id ? (
                <RenameBox initial={t.renamed ? t.title : ""} onDone={(v) => p.onRename(t.id, v)} />
              ) : (
                (!t.pinned || t.renamed) && <span className="tab-title">{t.title}</span>
              )}
              {t.dirty && <span className="tab-unsaved" aria-hidden />}
              {t.pinned ? (
                <Pin size={11} className="tab-pin" />
              ) : (
                // Mouse only: screen readers do not read inside a tab, and Ctrl+W closes the tab.
                <button
                  className="tab-close"
                  title="Close tab (Ctrl+W)"
                  tabIndex={-1}
                  aria-hidden
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => p.onClose(t.id)}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {overflow && arrow(1)}
      <button
        className="tab-new"
        title="New tab (Ctrl+T)"
        aria-label="New tab"
        aria-keyshortcuts="Control+T"
        onClick={p.onNew}
      >
        <Plus size={16} />
      </button>
      <button
        className="tab-new tab-new-menu"
        title="New terminal or profile"
        aria-label="New terminal or profile"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          p.onNewMenu(r.left, r.bottom + 4);
        }}
      >
        <ChevronDown size={14} />
      </button>
    </div>
  );
}
