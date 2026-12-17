// The search results: chips to show one type (and one extension), then the results grouped
// by type, best match first. Split out of SearchPanel.tsx (step 5).
import { Fragment } from "react";
import { Cloud } from "lucide-react";
import { parentOf } from "../lib/paths";
import type { SearchHit } from "../lib/types";
import { SysIcon } from "../explorer/apps";
import { extOf, Words } from "./searchText";
import type { SearchState } from "./useSearch";

interface Props {
  s: SearchState;
  /** Labels of the file types picked in the type menu, for the "no results" text. */
  chosen: string[];
  onOpen: (h: SearchHit) => void;
}

export function SearchResults({ s, chosen, onOpen }: Props) {
  const { q, query, scored, view, setView, counts, typeLabel, list, busy, done, sorted, types, only } = s;
  const { groups, at, setAt } = s;
  return (
    <div className="sp-results">
      {q && (scored.length > 0 || view.type) && (
        <div className="sr-filter">
          <div className="sr-chips" role="group" aria-label="Show results of one type">
            <button className={`sp-chip ${!view.type ? "on" : ""}`} onClick={() => setView({ type: null, ext: null })}>
              <span>All</span>
              <span className="sr-n">{scored.length}</span>
            </button>
            {counts.types.map(([id, c]) => (
              <button
                key={id}
                className={`sp-chip ${view.type === id ? "on" : ""}`}
                onClick={() => setView((v) => (v.type === id ? { type: null, ext: null } : { type: id, ext: null }))}
              >
                <span>{c.label}</span>
                <span className="sr-n">{c.n}</span>
              </button>
            ))}
            {view.type && !counts.types.some(([id]) => id === view.type) && (
              <button className="sp-chip on" onClick={() => setView({ type: null, ext: null })}>
                <span>{typeLabel(view.type) || "Other"}</span>
                <span className="sr-n">0</span>
              </button>
            )}
          </div>
          {view.type && counts.exts.length > 1 && (
            <div className="sr-chips sub" role="group" aria-label={`Show one kind of ${typeLabel(view.type)} file`}>
              <button
                className={`sp-chip ${view.ext == null ? "on" : ""}`}
                onClick={() => setView((v) => ({ ...v, ext: null }))}
              >
                <span>All {typeLabel(view.type)}</span>
              </button>
              {counts.exts.map(([e, n]) => (
                <button
                  key={e}
                  className={`sp-chip ${view.ext === e ? "on" : ""}`}
                  onClick={() => setView((v) => ({ ...v, ext: v.ext === e ? null : e }))}
                >
                  <span>{e ? `.${e}` : "No extension"}</span>
                  <span className="sr-n">{n}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="sp-list" ref={list}>
        {q && !busy && done && sorted.length === 0 && (
          <div className="sc-empty">
            {view.type
              ? `No ${view.ext != null ? (view.ext ? `.${view.ext}` : "") : typeLabel(view.type)} results for “${query.trim()}”.`
              : `No ${types.length ? chosen.join(", ") + " files" : only === "all" ? "files or folders" : only} match “${query.trim()}”.`}
          </div>
        )}
        {groups.map((g, gi) => {
          const start = groups.slice(0, gi).reduce((n, x) => n + x.items.length, 0);
          return (
            <Fragment key={g.label}>
              {(groups.length > 1 || view.type) && (
                <div className="sr-group">
                  {g.label}
                  <span className="sr-n">{g.items.length}</span>
                </div>
              )}
              {g.items.map((h, k) => {
                const i = start + k;
                return (
                  <div
                    key={h.path}
                    className={`sr-row ${i === at ? "on" : ""}`}
                    onMouseMove={() => i !== at && setAt(i)}
                    onClick={() => setAt(i)}
                    onDoubleClick={() => onOpen(h)}
                    title={h.path}
                  >
                    <span className="sr-icon">
                      <SysIcon path={h.path} ext={h.isDir ? null : extOf(h.name)} isDir={h.isDir} />
                    </span>
                    <span className="sr-text">
                      <span className="sr-name">
                        <span className="sr-nm">
                          <Words text={h.name} query={q} />
                        </span>
                        {h.cloud && (
                          <span
                            className="sr-cloud"
                            title="Online-only: search shows its name but doesn't open or download it"
                          >
                            <Cloud size={12} />
                          </span>
                        )}
                      </span>
                      <span className="sr-path">{parentOf(h.path) ?? h.path}</span>
                      {h.line && (
                        <span className="sr-line">
                          {h.line[0] > 0 && (
                            <span className="sr-ln">{extOf(h.name) === "pdf" ? `p. ${h.line[0]}` : h.line[0]}</span>
                          )}
                          <Words text={h.line[1]} query={q} />
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
