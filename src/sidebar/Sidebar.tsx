import { useCallback, useEffect, useRef, useState } from "react";
import type { Entry, Place, ShellMenuItem, SidePlace } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { APPS, baseName, isApps, samePath } from "../lib/paths";
import {
  AppWindow,
  Copy,
  Eject,
  Ellipsis,
  Eraser,
  FilePlus,
  FolderPlus,
  LayoutGrid,
  PencilLine,
  Pin,
  PinOff,
  Plus,
  SquareMinus,
  SquarePlus,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { ContextMenu, type MenuItem, type QuickAction } from "../ui/ContextMenu";
import { PlaceIcon, SyncBadge } from "../ui/FileIcon";
import { dropTarget } from "../lib/dnd";
import { formatSize } from "../lib/format";

type Kind = SidePlace["kind"] | "folder";

interface Props {
  places: Place[];
  cloud: SidePlace[];
  pinned: string[];
  drives: SidePlace[];
  linux: SidePlace[];
  /** The folder shown in the last column, highlighted in the tree. */
  current: string | null;
  showHidden: boolean;
  /** Changes whenever folders may have changed on disk, so open tree nodes reload. */
  refreshKey: number;
  width: number;
  /**
   * Open `path`, with the column view starting at the tree root `base`; optionally
   * select an item in it, and start renaming that item (a new folder).
   */
  onOpen: (base: string, path: string, select?: string, rename?: boolean) => void;
  onUnpin: (path: string) => void;
  onResize: (width: number) => void;
  shared: Shared;
}

/** What was right-clicked in the tree. */
interface MenuTarget {
  path: string;
  root: string;
  label: string;
  kind: Kind;
  depth: number;
  open: boolean;
  toggle: () => void;
}

interface TreeCtx {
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
const driveName = (label: string) => label.replace(/\s*\([A-Za-z]:\)$/, "");

/** The box for typing a drive's new name: Enter or clicking away saves, Esc cancels. */
function RenameBox({ initial, onDone }: { initial: string; onDone: (label: string | null) => void }) {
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
function UsageBar({ total, free }: { total: number; free: number }) {
  const used = Math.max(0, Math.min(1, (total - free) / total));
  const level = used >= 0.95 ? "full" : used >= 0.85 ? "high" : "ok";
  return (
    <span className="usage" aria-hidden>
      <span className={`usage-fill ${level}`} style={{ width: `${used * 100}%` }} />
    </span>
  );
}

/** One folder in the tree; its subfolders load the first time it's expanded. */
function TreeNode(p: {
  path: string;
  label: string;
  kind: Kind;
  depth: number;
  root: string;
  sync?: Entry["sync"];
  /** Drives: size and free space, shown as a bar under the name. */
  usage?: { total: number; free: number };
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
        title={p.usage ? `${p.path}\n${formatSize(p.usage.free)} free of ${formatSize(p.usage.total)}` : p.path}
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
                e.currentTarget.blur();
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
function focusStep(from: HTMLElement, delta: number) {
  const items = [...(from.closest(".sidebar")?.querySelectorAll<HTMLButtonElement>(".side-item") ?? [])];
  const i = items.indexOf(from as HTMLButtonElement);
  items[Math.max(0, Math.min(items.length - 1, i + delta))]?.focus();
}

export function Sidebar(p: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | null)[]; quick?: QuickAction[] } | null>(
    null,
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const menuSeq = useRef(0);
  const closeMenu = useCallback(() => setMenu(null), []);
  const fail = (e: unknown) => p.shared.toast(errorText(e));

  /** New folder or text file inside a sidebar item: show it in the files and start naming it. */
  const newItem = async (t: MenuTarget, kind: "folder" | "file") => {
    try {
      const created = kind === "folder" ? await api.createFolder(t.path) : await api.createFile(t.path);
      p.shared.bumpRefresh();
      p.onOpen(t.root, t.path, created, true);
    } catch (e) {
      fail(e);
    }
  };

  const renameDone = async (path: string, label: string | null) => {
    setRenaming(null);
    const old = p.drives.find((d) => samePath(d.path, path));
    if (label == null || !old || label.trim() === driveName(old.label)) return;
    try {
      await api.setDriveLabel(path, label);
      p.shared.bumpRefresh();
    } catch (e) {
      fail(e);
    }
  };

  /** Right-click on a sidebar item; drives get Windows' Format, Eject and Pin to Start too. */
  const openMenu = (e: React.MouseEvent, t: MenuTarget) => {
    e.preventDefault();
    const seq = ++menuSeq.current;
    const at = { x: e.clientX, y: e.clientY };
    const drive = t.depth === 0 && (t.kind === "drive" || t.kind === "removable");
    const quick: QuickAction[] = [
      {
        label: "Copy path",
        icon: Copy,
        action: () =>
          void navigator.clipboard.writeText(`"${t.path}"`).then(() => p.shared.toast("Path copied."), fail),
      },
      ...(drive ? [{ label: "Rename", icon: PencilLine, action: () => setRenaming(t.path) }] : []),
    ];
    setMenu({ ...at, items: menuItems(t, []), quick });
    // Format, Eject and Pin to Start come from Windows' own menu for the drive, so each is
    // there only when Explorer shows it and works the same. Windows can take a second to
    // build that menu, so they join the open menu when it's ready.
    if (drive)
      api
        .shellMenuItems(t.path)
        .then((shell) => seq === menuSeq.current && setMenu((m) => (m ? { ...m, items: menuItems(t, shell) } : m)))
        .catch(() => {});
  };

  const menuItems = (t: MenuTarget, shell: ShellMenuItem[]): (MenuItem | null)[] => {
    const fromWindows = (match: RegExp, label: string, icon: LucideIcon): MenuItem[] => {
      const found = shell.find((s) => !s.children.length && match.test(s.label.trim()));
      return found
        ? [
            {
              label,
              icon,
              action: () => void api.shellMenuInvoke(t.path, [found.label]).then(p.shared.bumpRefresh).catch(fail),
            },
          ]
        : [];
    };
    const pinned = p.pinned.some((x) => samePath(x, t.path));
    return [
      { label: t.open ? "Collapse" : "Expand", icon: t.open ? SquareMinus : SquarePlus, action: t.toggle },
      null,
      {
        label: "Open in new tab",
        icon: SquarePlus,
        action: () => p.shared.openTab({ kind: "explorer", base: t.root, path: t.path }),
      },
      { label: "Open in new window", icon: AppWindow, action: () => void api.openNewWindow(t.path).catch(fail) },
      ...fromWindows(/^format/i, "Format…", Eraser),
      ...fromWindows(/^eject$/i, "Eject", Eject),
      pinned
        ? { label: "Unpin from sidebar", icon: PinOff, action: () => p.onUnpin(t.path) }
        : { label: "Pin to sidebar", icon: Pin, action: () => p.shared.pin(t.path) },
      ...fromWindows(/^pin to start$/i, "Pin to Start", Pin),
      {
        label: "New",
        icon: Plus,
        children: [
          { label: "Folder", icon: FolderPlus, action: () => void newItem(t, "folder") },
          { label: "Text document", icon: FilePlus, action: () => void newItem(t, "file") },
        ],
      },
      { label: "Properties", icon: Wrench, action: () => void api.showProperties(t.path).catch(fail) },
      null,
      {
        label: "Show more options",
        icon: Ellipsis,
        action: () => setTimeout(() => api.shellMenuShow(t.path).then(p.shared.bumpRefresh).catch(fail), 60),
      },
    ];
  };

  const ctx: TreeCtx = {
    current: p.current,
    showHidden: p.showHidden,
    refreshKey: p.refreshKey,
    onOpen: p.onOpen,
    onMenu: openMenu,
    renaming,
    onRenameDone: (path: string, label: string | null) => void renameDone(path, label),
  };

  const root = (
    path: string,
    label: string,
    kind: Kind,
    onRemove?: () => void,
    usage?: { total: number; free: number },
  ) => (
    <TreeNode
      key={path}
      path={path}
      label={label}
      kind={kind}
      depth={0}
      root={path}
      usage={usage}
      ctx={ctx}
      onRemove={onRemove}
    />
  );

  const section = (title: string, list: SidePlace[]) =>
    list.length > 0 && (
      <>
        <h3>{title}</h3>
        <ul>
          {list.map((s) =>
            root(
              s.path,
              s.label,
              s.kind,
              undefined,
              s.total && s.free != null ? { total: s.total, free: s.free } : undefined,
            ),
          )}
        </ul>
      </>
    );

  // Drag the right edge to resize the sidebar.
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = p.width;
    const move = (ev: MouseEvent) => p.onResize(Math.max(160, Math.min(520, startW + ev.clientX - startX)));
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  return (
    <nav
      className="sidebar"
      style={{ width: p.width }}
      onKeyDown={(e) => {
        const el = document.activeElement as HTMLElement;
        if (!el?.classList.contains("side-item")) return;
        const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>(".side-item")];
        const i = items.indexOf(el as HTMLButtonElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          focusStep(el, e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          items[e.key === "Home" ? 0 : items.length - 1]?.focus();
        } else if (e.key === "Escape") {
          el.blur();
        } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey) {
          // A letter jumps to the next place starting with it.
          const ch = e.key.toLowerCase();
          for (let k = 1; k <= items.length; k++) {
            const b = items[(i + k) % items.length];
            if ((b.textContent ?? "").trim().toLowerCase().startsWith(ch)) {
              e.preventDefault();
              return b.focus();
            }
          }
        }
      }}
    >
      <div className="sidebar-scroll">
        <ul>
          <li>
            <div className={`tree-row ${isApps(p.current) ? "active" : ""}`} style={{ paddingLeft: 4 }}>
              <span className="twisty leaf" />
              <button
                className="side-item"
                title="Every installed app. Type to search, Enter to open."
                onClick={() => p.onOpen(APPS, APPS)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    p.onOpen(APPS, APPS);
                    e.currentTarget.blur();
                  }
                }}
              >
                <LayoutGrid size={16} strokeWidth={1.8} className="apps-glyph" />
                <span className="side-label">Apps</span>
              </button>
            </div>
          </li>
        </ul>
        <h3>Places</h3>
        <ul>{p.places.map((pl) => root(pl.path, pl.label, "folder"))}</ul>
        {section("Cloud", p.cloud)}
        {p.pinned.length > 0 && (
          <>
            <h3>Pinned</h3>
            <ul>{p.pinned.map((pin) => root(pin, baseName(pin), "folder", () => p.onUnpin(pin)))}</ul>
          </>
        )}
        {section("This PC", p.drives)}
        {section("Linux", p.linux)}
      </div>
      <div className="sidebar-resizer" onMouseDown={startResize} />
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} quick={menu.quick} onClose={closeMenu} />}
    </nav>
  );
}
