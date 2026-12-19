import { useEffect, useId, useMemo, useRef } from "react";
import type { Entry } from "../lib/types";
import { formatDate, formatSize } from "../lib/format";
import { SyncBadge } from "../ui/FileIcon";
import { RenameBox, type Mods } from "./ColumnView";
import { Highlight } from "../lib/fuzzy";
import { dropTarget, endDrag } from "../lib/dnd";
import { baseName } from "../lib/paths";
import { EntryIcon } from "./apps";
import { revealRow, useWindowed } from "./windowed";
import { useListFocus } from "./listFocus";

export type SortKey = "name" | "modified" | "created" | "type" | "size";
export interface Sort {
  key: SortKey;
  asc: boolean;
  /** Keep folders above files (on unless turned off). */
  foldersFirst?: boolean;
}

interface Props {
  /** This pane has the keyboard. */
  paneActive: boolean;
  entries: Entry[];
  /** Filter text, to highlight the matching letters. */
  query: string;
  selected: string | null;
  marked: Set<string>;
  folder: string;
  sort: Sort;
  cutPaths: Set<string>;
  renaming: string | null;
  previewEntry: Entry | null;
  /** What goes in the preview area (the preview, or the "See all" photo grid). */
  preview: React.ReactNode;
  error?: string;
  onSort: (key: SortKey) => void;
  onSelect: (entry: Entry, mods: Mods) => void;
  onDragStart: (e: React.DragEvent, entry: Entry) => void;
  onOpen: (entry: Entry) => void;
  onContextMenu: (e: React.MouseEvent, entry: Entry | null) => void;
  onRenameCommit: (path: string, newName: string) => void;
  onRenameCancel: () => void;
}

export function typeLabel(e: Entry) {
  if (e.appId) return "App";
  if (e.isDir) return "File folder";
  return e.extension ? `${e.extension.toUpperCase()} File` : "File";
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** Sort by the chosen column, folders first unless that's turned off. */
export function sortEntries(list: Entry[], sort: Sort): Entry[] {
  const dir = sort.asc ? 1 : -1;
  const byName = (a: Entry, b: Entry) => collator.compare(a.name, b.name);
  const foldersFirst = sort.foldersFirst !== false;
  return [...list].sort((a, b) => {
    if (foldersFirst && a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let c = 0;
    if (sort.key === "modified") c = (a.modified ?? 0) - (b.modified ?? 0);
    else if (sort.key === "created") c = (a.created ?? 0) - (b.created ?? 0);
    else if (sort.key === "size") c = a.size - b.size;
    else if (sort.key === "type") c = typeLabel(a).localeCompare(typeLabel(b));
    return (c || byName(a, b)) * dir;
  });
}

/** A Windows Explorer style list of one folder: name, status, date, type and size. */
export function DetailsView(p: Props) {
  const body = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => sortEntries(p.entries, p.sort), [p.entries, p.sort]);
  // Long folders draw only the rows in view (windowed.ts).
  const win = useWindowed(body, rows.length, ".drow");
  const msgId = useId();
  const msg = p.error || (rows.length === 0 ? "This folder is empty." : null);
  const grid = useRef<HTMLDivElement>(null);
  const cursor = useMemo(() => rows.findIndex((e) => e.path === p.selected), [rows, p.selected]);
  const { rowId, listProps } = useListFocus(grid, p.paneActive, cursor, win, p.renaming !== null);

  // Keep the selected row visible, drawn or not.
  useEffect(() => {
    const el = body.current;
    const index = rows.findIndex((e) => e.path === p.selected);
    if (!el || index < 0) return;
    if (win.on && win.rowH) return revealRow(el, index, win.rowH);
    const row = el.querySelector<HTMLElement>(".drow.selected");
    if (row) revealRow(el, index, row.offsetHeight);
    // (again once the row height is known: before that, a long list can't scroll to it)
  }, [p.selected, win.rowH]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (key: SortKey, label: string, cls = "") => {
    const sorted = p.sort.key === key;
    return (
      <div
        role="columnheader"
        className="dhead-cell"
        aria-sort={sorted ? (p.sort.asc ? "ascending" : "descending") : "none"}
      >
        <button className={`dhead ${cls}`} onClick={() => p.onSort(key)}>
          {label}
          {sorted && (
            <span className="sort-arrow" aria-hidden>
              {p.sort.asc ? "▲" : "▼"}
            </span>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="details-wrap">
      {/* A grid owns only rows: the message and spacer divs are hidden from screen readers,
          and the message is read as the grid's description instead. Row 1 is the header. */}
      <div
        ref={grid}
        className="details"
        role="grid"
        aria-label={baseName(p.folder)}
        aria-multiselectable
        aria-rowcount={rows.length + 1}
        aria-describedby={msg ? msgId : undefined}
        {...listProps}
      >
        <div className="details-header" role="row" aria-rowindex={1}>
          {header("name", "Name")}
          <span className="dhead static" role="columnheader">
            Status
          </span>
          {header("modified", "Date modified")}
          {header("type", "Type")}
          {header("size", "Size", "right")}
        </div>
        <div
          className="details-body"
          role="rowgroup"
          ref={body}
          {...dropTarget(p.folder)}
          onContextMenu={(e) => e.target === e.currentTarget && p.onContextMenu(e, null)}
        >
          {msg && (
            <div id={msgId} className={`column-msg ${p.error ? "error" : ""}`} aria-hidden>
              {msg}
            </div>
          )}
          {win.top > 0 && <div className="rows-gap" style={{ height: win.top }} aria-hidden />}
          {rows.slice(win.start, win.end).map((e, n) => {
            const selected = p.marked.size ? p.marked.has(e.path) : p.selected === e.path;
            return (
              <div
                key={e.path}
                id={rowId(win.start + n)}
                role="row"
                aria-selected={selected}
                aria-rowindex={win.start + n + 2}
                draggable={p.renaming !== e.path}
                onDragStart={(ev) => p.onDragStart(ev, e)}
                onDragEnd={endDrag}
                {...(e.isDir ? dropTarget(e.path) : {})}
                className={`drow ${selected ? "selected" : ""} ${e.hidden || p.cutPaths.has(e.path) ? "hidden-item" : ""}`}
                onClick={(ev) => p.onSelect(e, { ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey })}
                onDoubleClick={() => p.onOpen(e)}
                onContextMenu={(ev) => {
                  ev.stopPropagation();
                  p.onContextMenu(ev, e);
                }}
              >
                <span className="dcell name" role="gridcell">
                  <EntryIcon entry={e} />
                  {p.renaming === e.path ? (
                    <RenameBox
                      name={e.name}
                      isDir={e.isDir}
                      onCommit={(n) => p.onRenameCommit(e.path, n)}
                      onCancel={p.onRenameCancel}
                    />
                  ) : (
                    <span className="row-name">
                      <Highlight text={e.name} query={p.query} />
                    </span>
                  )}
                </span>
                <span className="dcell" role="gridcell">
                  {e.sync && <SyncBadge state={e.sync} />}
                </span>
                <span className="dcell muted" role="gridcell">
                  {formatDate(e.modified)}
                </span>
                <span className="dcell muted" role="gridcell">
                  {typeLabel(e)}
                </span>
                <span className="dcell muted right" role="gridcell">
                  {e.isDir || e.appId ? "" : formatSize(e.size)}
                </span>
              </div>
            );
          })}
          {win.bottom > 0 && <div className="rows-gap" style={{ height: win.bottom }} aria-hidden />}
          <div className="column-fill" aria-hidden onContextMenu={(ev) => p.onContextMenu(ev, null)} />
        </div>
      </div>
      {p.previewEntry && p.preview}
    </div>
  );
}
