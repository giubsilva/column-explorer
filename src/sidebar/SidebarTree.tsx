// The sidebar's folder tree: one node for each place, drive or folder, opened on demand,
// with the drive usage bar and the drive rename box. Split out of Sidebar.tsx (step 5).
import { useEffect, useRef, useState } from "react";
import type { Entry, SidePlace } from "../lib/types";
import { api } from "../lib/api";
import { samePath } from "../lib/paths";
import { PlaceIcon, SyncBadge } from "../ui/FileIcon";
import { dropTarget } from "../lib/dnd";
import { formatSize } from "../lib/format";
import { focusActiveList } from "../lib/focus";

export type Kind = SidePlace["kind"] | "folder";

/** What was right-clicked in the tree. */
export interface MenuTarget {
  path: string;
  root: string;
  label: string;
  kind: Kind;
  depth: number;
  open: boolean;
  toggle: () => void;
}

export interface TreeCtx {
  current: string | null;
  showHidden: boolean;
  refreshKey: number;
  onOpen: (base: string, path: string) => void;
  onMenu: (e: React.MouseEvent, t: MenuTarget) => void;
  /** The drive whose name is being edited. */
  renaming: string | null;
  onRenameDone: (path: string, label: string | null) => void;
}

/** A drive's name without its letter: "Music (D:)" → "Music". */
export const driveName = (label: string) => label.replace(/\s*\([A-Za-z]:\)$/, "");

/** The box for typing a drive's new name: Enter or clicking away saves, Esc cancels. */
export function RenameBox({ initial, onDone }: { initial: string; onDone: (label: string | null) => void }) {
  const done = useRef(false);
  const finish = (label: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(label);
  };
  return (
    <input
      className="side-rename"
      autoFocus
      spellCheck={false}
      defaultValue={initial}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** A drive's used space as a bar: green, orange from 85% full, red from 95%. */
export function UsageBar({ total, free }: { total: number; free: number }) {
  const used = Math.max(0, Math.min(1, (total - free) / total));
  const level = used >= 0.95 ? "full" : used >= 0.85 ? "high" : "ok";
  return (
    <span className="usage" aria-hidden>
      <span className={`usage-fill ${level}`} style={{ width: `${used * 100}%` }} />
    </span>
  );
}

/** One folder in the tree; its subfolders load the first time it's expanded. */
export function TreeNode(p: {
  path: string;
  label: string;
  kind: Kind;
  depth: number;
  root: string;
  sync?: Entry["sync"];
  /** Drives: size and free space, shown as a bar under the name. */
  usage?: { total: number; free: number };
  /** Network drives: the shared folder, shown as the tooltip so drives with the same name can be told apart. */
  remote?: string;
  ctx: TreeCtx;
  onRemove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [children, setChildren] = useState<Entry[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api
      .listDir(p.path, p.ctx.showHidden)
      .then((list) => !cancelled && setChildren(list.filter((e) => e.isDir)))
      .catch(() => !cancelled && setChildren([]));
    return () => {
      cancelled = true;
    };
  }, [open, p.path, p.ctx.showHidden, p.ctx.refreshKey]);

  const active = p.ctx.current != null && samePath(p.ctx.current, p.path);
  const leaf = children != null && children.length === 0;

  return (
    <li>
      <div
        className={`tree-row ${active ? "active" : ""}`}
        style={{ paddingLeft: 4 + p.depth * 14 }}
        title={
          p.usage ? `${p.path}\n${formatSize(p.usage.free)} free of ${formatSize(p.usage.total)}` : (p.remote ?? p.path)
        }
        {...dropTarget(p.path)}
        onContextMenu={(e) =>
          p.ctx.onMenu(e, {
            path: p.path,
            root: p.root,
            label: p.label,
            kind: p.kind,
            depth: p.depth,
            open,
            toggle: () => setOpen((o) => !o),
          })
        }
      >
        <button
          className={`twisty ${open ? "open" : ""} ${leaf ? "leaf" : ""}`}
          onClick={() => setOpen(!open)}
          aria-label={open ? "Collapse" : "Expand"}
          tabIndex={-1}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
        {p.ctx.renaming === p.path ? (
          <RenameBox initial={driveName(p.label)} onDone={(label) => p.ctx.onRenameDone(p.path, label)} />
        ) : (
          <button
            className={`side-item ${p.usage ? "has-usage" : ""}`}
            onClick={() => p.ctx.onOpen(p.root, p.path)}
            onDoubleClick={() => setOpen(!open)}
            onKeyDown={(e) => {
              // → opens a folder in the tree (or steps into it), ← closes it (or goes to its parent).
              if (e.key === "ArrowRight") {
                e.preventDefault();
                if (!open) setOpen(true);
                else focusStep(e.currentTarget, 1);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                if (open) setOpen(false);
                else
                  e.currentTarget
                    .closest("ul")
                    ?.closest("li")
                    ?.querySelector<HTMLButtonElement>(":scope > .tree-row .side-item")
                    ?.focus();
              } else if (e.key === "Enter") {
                // Show it, and hand the keyboard to the files.
                e.preventDefault();
                p.ctx.onOpen(p.root, p.path);
                if (!focusActiveList()) e.currentTarget.blur();
              }
            }}
          >
            {p.usage ? (
              <>
                <span className="side-line">
                  <PlaceIcon kind={p.kind} />
                  <span className="side-label">{p.label}</span>
                </span>
                <UsageBar total={p.usage.total} free={p.usage.free} />
              </>
            ) : (
              <>
                <PlaceIcon kind={p.kind} />
                <span className="side-label">{p.label}</span>
                {p.sync === "cloud" && <SyncBadge state="cloud" />}
              </>
            )}
          </button>
        )}
        {p.onRemove && (
          <button className="unpin" title="Remove from sidebar" onClick={p.onRemove}>
            ×
          </button>
        )}
      </div>
      {open && children && children.length > 0 && (
        <ul>
          {children.map((c) => (
            <TreeNode
              key={c.path}
              path={c.path}
              label={c.name}
              kind="folder"
              depth={p.depth + 1}
              root={p.root}
              sync={c.sync}
              ctx={p.ctx}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Move the keyboard to the tree item `delta` places away from `from`. */
export function focusStep(from: HTMLElement, delta: number) {
  const items = [...(from.closest(".sidebar")?.querySelectorAll<HTMLButtonElement>(".side-item") ?? [])];
  const i = items.indexOf(from as HTMLButtonElement);
  items[Math.max(0, Math.min(items.length - 1, i + delta))]?.focus();
}
