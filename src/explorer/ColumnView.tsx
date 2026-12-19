import { useEffect, useId, useLayoutEffect, useMemo, useRef } from "react";
import type { Column, Entry } from "../lib/types";
import { SyncBadge } from "../ui/FileIcon";
import { dropTarget, endDrag } from "../lib/dnd";
import { Highlight } from "../lib/fuzzy";
import { baseName } from "../lib/paths";
import { EntryIcon } from "./apps";
import { revealRow, useWindowed } from "./windowed";
import { useListFocus } from "./listFocus";

export interface Mods {
  ctrl: boolean;
  shift: boolean;
}

export const DEFAULT_COLUMN_WIDTH = 240;

interface Props {
  /** This pane has the keyboard. */
  paneActive: boolean;
  columns: Column[];
  activeCol: number;
  /** Entries to show for column i (filter applied). */
  visible: (i: number) => Entry[];
  /** Filter text for column i, to highlight the matching letters. */
  query: (i: number) => string;
  widths: number[];
  cutPaths: Set<string>;
  /** Items picked with Ctrl/Shift in column `markedCol` (several selected). */
  marked: Set<string>;
  markedCol: number;
  renaming: string | null;
  previewEntry: Entry | null;
  /** What goes in the preview area (the preview, or the "See all" photo grid). */
  preview: React.ReactNode;
  onSelect: (col: number, entry: Entry, mods: Mods) => void;
  onDragStart: (e: React.DragEvent, col: number, entry: Entry) => void;
  onOpen: (entry: Entry) => void;
  onFocusColumn: (col: number) => void;
  onContextMenu: (e: React.MouseEvent, col: number, entry: Entry | null) => void;
  onRenameCommit: (path: string, newName: string) => void;
  onRenameCancel: () => void;
  onResize: (col: number, width: number) => void;
}

export function ColumnView(p: Props) {
  const scroller = useRef<HTMLDivElement>(null);

  const spacer = useRef<HTMLDivElement>(null);
  const keep = useRef({ key: "", width: 0 });
  const lastPaths = useRef<string[]>([]);

  // While you move up and down in one column, what follows it swaps between a folder
  // column and the preview, which have different widths. Hold the widest size seen
  // so the scroll area never shrinks under you and snaps the view back and forth.
  const prefix = p.columns
    .slice(0, p.activeCol + 1)
    .map((c) => c.path)
    .join("|");
  useLayoutEffect(() => {
    const el = scroller.current;
    const pad = spacer.current;
    if (!el || !pad) return;
    const natural = el.scrollWidth - pad.offsetWidth;
    const k = keep.current;
    k.width = k.key === prefix ? Math.max(k.width, natural) : natural;
    k.key = prefix;
    pad.style.width = `${Math.max(0, k.width - natural)}px`;
  });

  // Bring the newest column (or the preview) into view, scrolling only as far as needed.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const items = el.querySelectorAll<HTMLElement>(":scope > .column-wrap, :scope > .preview");
    const last = items[items.length - 1];
    const active = el.querySelector<HTMLElement>(`:scope > .column-wrap:nth-child(${p.activeCol + 1})`);
    if (!last) return;
    let left = el.scrollLeft;
    const right = last.offsetLeft + last.offsetWidth;
    if (right > left + el.clientWidth) left = right - el.clientWidth;
    // ...but never so far that the column you're working in slides out on the left.
    if (active && active.offsetLeft < left) left = active.offsetLeft;
    if (Math.abs(left - el.scrollLeft) > 1) el.scrollLeft = left;
  }, [p.columns.length, p.previewEntry?.path, p.activeCol]);

  // A column now showing a different folder starts at the top.
  useEffect(() => {
    const paths = p.columns.map((c) => c.path);
    paths.forEach((path, i) => {
      if (lastPaths.current[i] !== undefined && lastPaths.current[i] !== path) {
        const col = scroller.current?.querySelector<HTMLElement>(`[data-col="${i}"]`);
        if (col) col.scrollTop = 0;
      }
    });
    lastPaths.current = paths;
  }, [p.columns]);

  // Drag a column's right edge to change its width; double-click resets it.
  const startResize = (e: React.MouseEvent, col: number) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = p.widths[col] || (e.currentTarget as HTMLElement).parentElement!.offsetWidth;
    document.body.classList.add("resizing");
    const move = (ev: MouseEvent) => p.onResize(col, Math.max(120, Math.min(900, startW + ev.clientX - startX)));
    const up = () => {
      document.body.classList.remove("resizing");
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  return (
    <div className="columns" ref={scroller}>
      {p.columns.map((col, i) => {
        const entries = p.visible(i);
        return (
          <div
            className="column-wrap"
            key={i}
            style={{ width: p.widths[i] || `calc(${DEFAULT_COLUMN_WIDTH}px * var(--text-scale, 1))` }}
          >
            <ColumnList p={p} i={i} col={col} entries={entries} />
            <div
              className="col-resizer"
              title="Drag to resize, double-click to reset"
              onMouseDown={(e) => startResize(e, i)}
              onDoubleClick={() => p.onResize(i, 0)}
            />
          </div>
        );
      })}
      {p.previewEntry && p.preview}
      <div className="columns-spacer" ref={spacer} aria-hidden />
    </div>
  );
}

/** One column's list of items. Long folders draw only the rows in view (windowed.ts). */
function ColumnList({ p, i, col, entries }: { p: Props; i: number; col: Column; entries: Entry[] }) {
  const box = useRef<HTMLDivElement>(null);
  const win = useWindowed(box, entries.length, ".row");
  const active = i === p.activeCol;
  const msgId = useId();
  const msg = col.error || (!col.loading && entries.length === 0 ? "Empty" : null);
  const cursor = useMemo(() => entries.findIndex((e) => e.path === col.selected), [entries, col.selected]);
  const { rowId, listProps } = useListFocus(box, p.paneActive && active, cursor, win, p.renaming !== null);

  // Keep the keyboard-selected row visible, scrolling only this column (never sideways).
  useEffect(() => {
    const el = box.current;
    if (!active || !el || !col.selected) return;
    const index = entries.findIndex((e) => e.path === col.selected);
    if (index < 0) return;
    if (win.on && win.rowH) return revealRow(el, index, win.rowH);
    const row = el.querySelector<HTMLElement>(".row.selected");
    if (row) revealRow(el, index, row.offsetHeight);
    // (again once the row height is known: before that, a long list can't scroll to it)
  }, [active, col.selected, entries, win.rowH]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // A listbox owns only options: the message and spacer divs are hidden from screen readers,
    // and the message is read as the list's description instead.
    <div
      ref={box}
      data-col={i}
      role="listbox"
      aria-label={baseName(col.path)}
      aria-multiselectable
      aria-busy={col.loading}
      aria-describedby={msg ? msgId : undefined}
      {...listProps}
      className={`column ${i === p.activeCol ? "active" : ""}`}
      {...dropTarget(col.path)}
      onMouseDown={() => p.onFocusColumn(i)}
      onContextMenu={(e) => {
        if (e.target === e.currentTarget) p.onContextMenu(e, i, null);
      }}
    >
      {msg && (
        <div id={msgId} className={`column-msg ${col.error ? "error" : "empty"}`} aria-hidden>
          {msg}
        </div>
      )}
      {win.top > 0 && <div className="rows-gap" style={{ height: win.top }} aria-hidden />}
      {entries.slice(win.start, win.end).map((entry, n) => {
        const selected =
          i === p.markedCol && p.marked.size > 0 ? p.marked.has(entry.path) : col.selected === entry.path;
        return (
          <div
            key={entry.path}
            // While the name is being edited, the row is not an option: an option's content is
            // hidden from screen readers, and the name box must be heard.
            {...(p.renaming !== entry.path && {
              id: rowId(win.start + n),
              role: "option",
              "aria-selected": selected,
              "aria-setsize": entries.length,
              "aria-posinset": win.start + n + 1,
            })}
            draggable={p.renaming !== entry.path}
            onDragStart={(e) => p.onDragStart(e, i, entry)}
            onDragEnd={endDrag}
            {...(entry.isDir ? dropTarget(entry.path) : {})}
            className={`row ${selected ? "selected" : ""} ${entry.hidden || p.cutPaths.has(entry.path) ? "hidden-item" : ""}`}
            title={entry.name}
            onClick={(e) => p.onSelect(i, entry, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })}
            onDoubleClick={() => p.onOpen(entry)}
            onContextMenu={(e) => {
              e.stopPropagation();
              p.onContextMenu(e, i, entry);
            }}
          >
            <EntryIcon entry={entry} />
            {p.renaming === entry.path ? (
              <RenameBox
                name={entry.name}
                isDir={entry.isDir}
                onCommit={(n) => p.onRenameCommit(entry.path, n)}
                onCancel={p.onRenameCancel}
              />
            ) : (
              <span className="row-name">
                <Highlight text={entry.name} query={p.query(i)} />
              </span>
            )}
            {entry.sync && <SyncBadge state={entry.sync} />}
            {entry.isDir && (
              <span className="chevron" aria-hidden>
                ›
              </span>
            )}
          </div>
        );
      })}
      {win.bottom > 0 && <div className="rows-gap" style={{ height: win.bottom }} aria-hidden />}
      {/* Empty space below the rows still gets the folder's context menu. */}
      <div className="column-fill" aria-hidden onContextMenu={(e) => p.onContextMenu(e, i, null)} />
    </div>
  );
}

export function RenameBox(p: { name: string; isDir: boolean; onCommit: (n: string) => void; onCancel: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    // Select the name without its extension, as Windows Explorer does.
    const dot = p.isDir ? -1 : p.name.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : p.name.length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <input
      ref={ref}
      className="rename-input"
      aria-label="Name"
      defaultValue={p.name}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") p.onCommit(e.currentTarget.value);
        if (e.key === "Escape") p.onCancel();
      }}
      onBlur={(e) => {
        if (e.currentTarget.value !== p.name) p.onCommit(e.currentTarget.value);
        else p.onCancel();
      }}
    />
  );
}
