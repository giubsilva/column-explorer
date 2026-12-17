import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  Check,
  ChevronDown,
  Cloud,
  File,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  ListFilter,
  Search,
  X,
  Zap,
} from "lucide-react";
import { api, errorText, type SearchKind, type SearchOnly } from "../lib/api";
import { baseName, parentOf } from "../lib/paths";
import type { Entry, InstantStatus, SearchDone, SearchHit } from "../lib/types";
import { SysIcon } from "../explorer/apps";
import { Preview } from "../explorer/Preview";
import { byLabel, extsOf, FILE_TYPES, typeOf } from "./fileTypes";

/** Results shown at once; more are counted but not drawn (narrow the search instead). */
const SHOWN = 300;

let nextSearch = 1;

const extOf = (name: string) => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : null;
};

/** Search terms as the search uses them: single words, and "quoted phrases" kept whole. */
const termsOf = (query: string) =>
  query
    .toLowerCase()
    .split('"')
    .flatMap((part, i) =>
      i % 2 ? [part.trim().replace(/\s+/g, " ")].filter(Boolean) : part.split(/\s+/).filter(Boolean),
    );

/** Best first: exact name, then names starting with the search, then shorter paths. */
function score(h: SearchHit, query: string) {
  const q = query.replace(/"/g, " ").replace(/\s+/g, " ").trim();
  const name = h.name.toLowerCase();
  const stem = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;
  let s = 0;
  if (stem === q || name === q) s += 1000;
  else if (name.startsWith(q)) s += 500;
  else if (name.startsWith(q.split(/\s+/)[0] ?? "")) s += 200;
  if (h.line) s -= 300;
  return s - Math.min(h.name.length, 200) - h.path.length / 1000;
}

/** Marks every search word inside `text` (case ignored). */
function Words({ text, query }: { text: string; query: string }) {
  const words = termsOf(query);
  if (!words.length) return <>{text}</>;
  const lower = text.toLowerCase();
  const on = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  }
  const parts: { s: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === on[i]) last.s += text[i];
    else parts.push({ s: text[i], hit: on[i] });
  }
  return (
    <>
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="match">
            {p.s}
          </mark>
        ) : (
          <span key={i}>{p.s}</span>
        ),
      )}
    </>
  );
}

const ENGINE_LABEL: Record<string, string> = {
  index: "instant index",
  cache: "drive cache",
  "cache-updating": "drive cache (refreshing)",
  walk: "folder scan",
  "windows-search": "Windows Search (inside files)",
};

/** Can this folder be searched as a folder (a real drive or network path)? */
const searchable = (p: string | null | undefined) =>
  !!p && (/^[a-z]:[\\/]/i.test(p) || p.startsWith("\\\\") || p.startsWith("/"));

/**
 * Search panel (Ctrl+Shift+F): finds files and folders by name in this folder, this drive
 * or everywhere, without Windows Search. Optional content search for text files.
 * Online-only cloud files are listed by name only: never opened, previewed or downloaded.
 */
export function SearchPanel(p: {
  folder: string | null;
  showHidden: boolean;
  onClose: () => void;
  /** Show a folder (or a file inside its folder) in the file pane. */
  onReveal: (path: string, isDir: boolean) => void;
  onToast: (msg: string) => void;
}) {
  const folderOk = searchable(p.folder);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SearchKind>(() => {
    const k = (localStorage.getItem("searchKind") ?? "folder") as SearchKind;
    return k === "folder" && !folderOk ? "drive" : k;
  });
  const [contents, setContents] = useState(() => localStorage.getItem("searchContents") === "true");
  const [only, setOnly] = useState<SearchOnly>(() => (localStorage.getItem("searchOnly") as SearchOnly) || "all");
  /** Before: the file types the search looks for (none: any). Remembered. */
  const [types, setTypes] = useState<string[]>(() => {
    try {
      const v: unknown = JSON.parse(localStorage.getItem("searchTypes") ?? "[]");
      return Array.isArray(v)
        ? v.filter((id): id is string => typeof id === "string" && FILE_TYPES.some((t) => t.id === id))
        : [];
    } catch {
      return [];
    }
  });
  const [typeMenu, setTypeMenu] = useState(false);
  /** After: which group of results to show (a type, then one of its extensions). */
  const [view, setView] = useState<{ type: string | null; ext: string | null }>({ type: null, ext: null });
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [done, setDone] = useState<SearchDone | null>(null);
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState(0);
  const [instant, setInstant] = useState<InstantStatus | null>(null);
  const [enabling, setEnabling] = useState(false);
  const [entry, setEntry] = useState<Entry | null>(null);
  const current = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => input.current?.focus(), []);
  // A click inside the PDF preview gives the keyboard to the PDF viewer, whose keys never
  // reach the panel: take it back, so Esc and the arrows keep working (the mouse still works there).
  useEffect(() => {
    const back = () =>
      setTimeout(() => {
        const el = document.activeElement;
        if (el?.tagName === "IFRAME" && panel.current?.contains(el)) panel.current.focus();
      }, 0);
    window.addEventListener("blur", back);
    return () => window.removeEventListener("blur", back);
  }, []);
  useEffect(() => localStorage.setItem("searchKind", kind), [kind]);
  useEffect(() => localStorage.setItem("searchContents", String(contents)), [contents]);
  useEffect(() => localStorage.setItem("searchOnly", only), [only]);
  useEffect(() => localStorage.setItem("searchTypes", JSON.stringify(types)), [types]);
  useEffect(() => setAt(0), [view.type, view.ext]);

  // Listen for results; only the latest search's results are kept.
  useEffect(() => {
    const offs: Promise<() => void>[] = [
      listen<{ id: number; hits: SearchHit[] }>("search-hits", (ev) => {
        if (ev.payload.id === current.current) setHits((h) => (h.length >= 5000 ? h : h.concat(ev.payload.hits)));
      }),
      listen<SearchDone>("search-done", (ev) => {
        if (ev.payload.id !== current.current) return;
        setDone(ev.payload);
        setBusy(false);
      }),
    ];
    return () => {
      offs.forEach((o) => void o.then((f) => f()));
      // A search that already ended can't be cancelled: nothing to do then.
      if (current.current) api.searchCancel(current.current).catch(() => {});
    };
  }, []);

  // Instant search state; checked again every few seconds while a drive is being indexed.
  useEffect(() => {
    let stop = false;
    let timer = 0;
    const check = () =>
      api
        .instantSearchStatus()
        .then((s) => {
          if (stop) return;
          setInstant(s);
          if (s.state === "starting") timer = window.setTimeout(check, 3000);
        })
        .catch(() => {});
    void check();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [enabling]);

  // Start a new search shortly after typing stops (and cancel the previous one).
  useEffect(() => {
    const q = query.trim();
    if (current.current) api.searchCancel(current.current).catch(() => {});
    current.current = 0;
    setHits([]);
    setDone(null);
    setAt(0);
    if (!q) {
      setBusy(false);
      return;
    }
    const t = setTimeout(() => {
      const id = nextSearch++;
      current.current = id;
      setBusy(true);
      const scope = kind === "folder" ? (p.folder ?? "") : p.folder && searchable(p.folder) ? p.folder : "C:\\";
      api.searchStart(id, q, scope, kind, only, extsOf(types), contents, p.showHidden).catch((e) => {
        setBusy(false);
        p.onToast(errorText(e));
      });
    }, 140);
    return () => clearTimeout(t);
  }, [query, kind, only, types.join(), contents, p.showHidden]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  // Every result with its score and type; counts per type (and per extension of the type shown).
  const scored = useMemo(
    () =>
      hits
        .filter((h) => only === "all" || h.isDir === (only === "folders"))
        .map((h) => ({ h, s: score(h, q), t: typeOf(h.name, h.isDir) })),
    [hits, q, only],
  );
  const counts = useMemo(() => {
    const byType = new Map<string, { label: string; n: number }>();
    const byExt = new Map<string, number>();
    for (const { t } of scored) {
      const c = byType.get(t.id) ?? { label: t.label, n: 0 };
      c.n++;
      byType.set(t.id, c);
      if (t.id === view.type) byExt.set(t.ext ?? "", (byExt.get(t.ext ?? "") ?? 0) + 1);
    }
    return {
      types: [...byType.entries()].sort((a, b) => byLabel(a[1].label, b[1].label)),
      exts: [...byExt.entries()].sort((a, b) => a[0].localeCompare(b[0])),
    };
  }, [scored, view.type]);
  // What the list shows: the best matches in the chosen group, grouped by type (or, inside
  // a type, by extension), groups A to Z, best match first in each.
  const groups = useMemo(() => {
    const shown = scored
      .filter((x) => (!view.type || x.t.id === view.type) && (view.ext == null || (x.t.ext ?? "") === view.ext))
      .sort((a, b) => b.s - a.s)
      .slice(0, SHOWN);
    const map = new Map<string, SearchHit[]>();
    for (const x of shown) {
      const key = view.type ? (x.t.ext ? `.${x.t.ext}` : "No extension") : x.t.label;
      map.set(key, [...(map.get(key) ?? []), x.h]);
    }
    return [...map.entries()].sort((a, b) => byLabel(a[0], b[0])).map(([label, items]) => ({ label, items }));
  }, [scored, view]);
  /** The results in the order shown, for the arrow keys. */
  const sorted = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const typeLabel = (id: string | null) =>
    counts.types.find(([k]) => k === id)?.[1].label ?? FILE_TYPES.find((t) => t.id === id)?.label ?? "";
  const sel = sorted[Math.min(at, sorted.length - 1)];

  useEffect(() => {
    list.current?.querySelector(".sr-row.on")?.scrollIntoView({ block: "nearest" });
  }, [at]);

  // Details for the picked result. Online-only files are never touched.
  useEffect(() => {
    setEntry(null);
    if (!sel || sel.cloud) return;
    const t = setTimeout(
      () =>
        api
          .fileInfo(sel.path)
          .then(setEntry)
          .catch(() => {}),
      120,
    );
    return () => clearTimeout(t);
  }, [sel?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (h: SearchHit | undefined, reveal = false) => {
    if (!h) return;
    if (h.isDir || reveal) {
      p.onReveal(h.path, h.isDir && !reveal);
      p.onClose();
    } else {
      api.open(h.path).catch((e) => p.onToast(errorText(e)));
    }
  };

  const enable = async () => {
    setEnabling(true);
    try {
      await api.enableInstantSearch();
      p.onToast("Instant search is on. Your drives are being indexed in the background.");
    } catch (e) {
      p.onToast(errorText(e));
    }
    setEnabling(false);
  };

  const disable = async () => {
    setEnabling(true);
    try {
      await api.disableInstantSearch();
      p.onToast("Instant search is off.");
    } catch (e) {
      p.onToast(errorText(e));
    }
    setEnabling(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (typeMenu && e.key === "Escape") {
      e.preventDefault();
      return setTypeMenu(false);
    }
    const n = sorted.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (n) setAt((i) => (Math.min(i, n - 1) + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      setAt((i) => Math.max(0, Math.min(n - 1, i + (e.key === "PageDown" ? 10 : -10))));
    } else if (e.key === "Enter") {
      e.preventDefault();
      open(sel, e.ctrlKey || e.altKey);
    } else if (e.key === "Escape" || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f")) {
      e.preventDefault();
      p.onClose();
    } else if (e.altKey && ["1", "2", "3"].includes(e.key)) {
      e.preventDefault();
      const k = (["folder", "drive", "all"] as const)[Number(e.key) - 1];
      if (k !== "folder" || folderOk) setKind(k);
    } else if (e.altKey && e.key.toLowerCase() === "t") {
      e.preventDefault();
      setOnly((o) => (o === "all" ? "folders" : o === "folders" ? "files" : "all"));
    } else if (e.altKey && e.key.toLowerCase() === "c") {
      e.preventDefault();
      setContents((v) => !v);
    }
  };

  const drive = p.folder && /^[a-z]:/i.test(p.folder) ? p.folder.slice(0, 2).toUpperCase() : "C:";
  const scopes: { k: SearchKind; label: string; icon: React.ReactNode; title: string }[] = [
    {
      k: "folder",
      label: folderOk ? baseName(p.folder!) || p.folder! : "This folder",
      icon: <FolderOpen size={14} />,
      title: "This folder and everything inside it (Alt+1)",
    },
    { k: "drive", label: `Drive ${drive}`, icon: <HardDrive size={14} />, title: "The whole drive (Alt+2)" },
    { k: "all", label: "Everywhere", icon: <Search size={14} />, title: "Every drive on this PC (Alt+3)" },
  ];

  const engines = done?.engines.map((e) => ENGINE_LABEL[e] ?? e).join(" + ");
  const status = !q
    ? contents
      ? "Searches names, and the text inside text and code, Word, Excel, PowerPoint and PDF files (from Windows Search where it indexes the folder: instant)."
      : 'Type part of a name. Several words match in any order; "words in quotes" stay together.'
    : busy
      ? `Searching… ${hits.length.toLocaleString()} found so far`
      : done
        ? `${done.total.toLocaleString()} ${done.total === 1 ? "result" : "results"}${done.total > SHOWN ? ` (best ${SHOWN} shown)` : ""} in ${(done.ms / 1000).toFixed(2)} s · ${engines}${done.error ? ` · ${done.error}` : ""}`
        : "";

  const indexing = instant?.drives.filter((d) => d.state === "building").map((d) => `${d.letter}:`);
  const ready = instant?.drives.filter((d) => d.state === "ready").map((d) => `${d.letter}:`);

  const toggleType = (id: string) => {
    setTypes((ts) => (ts.includes(id) ? ts.filter((x) => x !== id) : [...ts, id]));
    setView({ type: null, ext: null });
    if (only === "folders") setOnly("all");
  };
  const chosen = FILE_TYPES.filter((t) => types.includes(t.id)).map((t) => t.label);
  const typeButton =
    chosen.length === 0 ? "Any type" : chosen.length === 1 ? chosen[0] : `${chosen[0]} +${chosen.length - 1}`;

  return (
    <div className="modal-backdrop" onMouseDown={p.onClose}>
      <div
        className="modal search-panel"
        onMouseDown={(e) => {
          e.stopPropagation();
          if (typeMenu && !(e.target as HTMLElement).closest(".sp-type")) setTypeMenu(false);
        }}
        onKeyDown={onKeyDown}
        // Clicking a result or an empty spot keeps the keyboard in the panel, so Esc and the
        // arrows still work (those spots can't take focus themselves).
        tabIndex={-1}
        ref={panel}
        role="dialog"
        aria-label="Search"
      >
        <div className="sp-top">
          <div className="sc-search">
            <Search size={16} />
            <input
              ref={input}
              value={query}
              spellCheck={false}
              placeholder={contents ? "Search names and text inside files…" : "Search files and folders…"}
              onChange={(e) => setQuery(e.target.value)}
            />
            {busy && <span className="sp-spin" aria-label="Searching" />}
            {query && (
              <button className="sp-clear" title="Clear" onClick={() => (setQuery(""), input.current?.focus())}>
                <X size={14} />
              </button>
            )}
          </div>
          <div className="sp-scopes">
            {scopes.map((s) => (
              <button
                key={s.k}
                className={`sp-chip ${kind === s.k ? "on" : ""}`}
                disabled={s.k === "folder" && !folderOk}
                title={s.title}
                onClick={() => (setKind(s.k), input.current?.focus())}
              >
                {s.icon}
                <span>{s.label}</span>
              </button>
            ))}
            <span className="sp-gap" />
            <div className="sp-seg" role="radiogroup" aria-label="Show" title="Show folders, files or both (Alt+T)">
              {(
                [
                  ["all", "All", null],
                  ["folders", "Folders", <Folder key="f" size={13} />],
                  ["files", "Files", <File key="d" size={13} />],
                ] as const
              ).map(([k, label, icon]) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={only === k}
                  className={only === k ? "on" : ""}
                  disabled={k === "folders" && types.length > 0}
                  title={
                    k === "folders" && types.length > 0
                      ? "File types are chosen, so only files are searched"
                      : undefined
                  }
                  onClick={() => (setOnly(k), input.current?.focus())}
                >
                  {icon}
                  {label}
                </button>
              ))}
            </div>
            <div className="sp-type">
              <button
                className={`sp-chip ${types.length ? "on" : ""}`}
                title="Search only these file types: PDF, Excel, Word… (faster, and the results aren't crowded out by other files)"
                aria-haspopup="menu"
                aria-expanded={typeMenu}
                onClick={() => setTypeMenu((v) => !v)}
              >
                <ListFilter size={14} />
                <span>{typeButton}</span>
                <ChevronDown size={12} />
              </button>
              {typeMenu && (
                <div className="sp-type-menu" role="menu">
                  <button
                    role="menuitemcheckbox"
                    aria-checked={types.length === 0}
                    onClick={() => (setTypes([]), setView({ type: null, ext: null }))}
                  >
                    <span className="sp-check">{types.length === 0 && <Check size={13} />}</span>
                    Any type
                  </button>
                  <hr />
                  {FILE_TYPES.map((t) => (
                    <button
                      key={t.id}
                      role="menuitemcheckbox"
                      aria-checked={types.includes(t.id)}
                      title={t.exts.map((e) => `.${e}`).join("  ")}
                      onClick={() => toggleType(t.id)}
                    >
                      <span className="sp-check">{types.includes(t.id) && <Check size={13} />}</span>
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              className={`sp-chip ${contents ? "on" : ""}`}
              title="Also look inside files: text and code, Word, Excel, PowerPoint and PDF (Alt+C). Online-only files are never opened."
              onClick={() => (setContents((v) => !v), input.current?.focus())}
            >
              <FileText size={14} />
              <span>Contents</span>
            </button>
          </div>
        </div>

        <div className="sp-body">
          <div className="sp-results">
            {q && (scored.length > 0 || view.type) && (
              <div className="sr-filter">
                <div className="sr-chips" role="group" aria-label="Show results of one type">
                  <button
                    className={`sp-chip ${!view.type ? "on" : ""}`}
                    onClick={() => setView({ type: null, ext: null })}
                  >
                    <span>All</span>
                    <span className="sr-n">{scored.length}</span>
                  </button>
                  {counts.types.map(([id, c]) => (
                    <button
                      key={id}
                      className={`sp-chip ${view.type === id ? "on" : ""}`}
                      onClick={() =>
                        setView((v) => (v.type === id ? { type: null, ext: null } : { type: id, ext: null }))
                      }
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
                  <div
                    className="sr-chips sub"
                    role="group"
                    aria-label={`Show one kind of ${typeLabel(view.type)} file`}
                  >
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
                          onDoubleClick={() => open(h)}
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
                                  <span className="sr-ln">
                                    {extOf(h.name) === "pdf" ? `p. ${h.line[0]}` : h.line[0]}
                                  </span>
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
          <div className="sp-side">
            {sel && sel.cloud && (
              <aside className="preview">
                <div className="preview-media icon-only">
                  <Cloud size={56} />
                </div>
                <h2 className="preview-name">{sel.name}</h2>
                <p className="sp-note">
                  Online-only file. Search shows its name but doesn't open, preview or download it.
                </p>
              </aside>
            )}
            {sel && !sel.cloud && entry && <Preview entry={entry} contents={!sel.isDir} />}
            {sel && (
              <div className="sp-actions">
                {sel.isDir && (
                  <button className="preview-open" onClick={() => open(sel)} title="Enter">
                    Go to folder
                  </button>
                )}
                <button className="preview-open secondary" onClick={() => open(sel, true)} title="Ctrl+Enter">
                  Show in folder
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="sp-foot">
          <span className="sp-status">{status}</span>
          <span className="sp-instant">
            {instant?.state === "off" && (
              <button
                className="sp-enable"
                disabled={enabling}
                onClick={enable}
                title="Indexes your NTFS drives the way Everything does. Windows asks for admin permission once."
              >
                <Zap size={13} /> {enabling ? "Waiting for permission…" : "Turn on instant search"}
              </button>
            )}
            {instant?.state === "starting" && (
              <span className="sp-indexing">
                <Zap size={13} />{" "}
                {indexing?.length
                  ? `Indexing ${indexing.join(", ")}…`
                  : (instant.message ?? "Instant search is starting…")}
              </span>
            )}
            {instant?.state === "ready" && (
              <span className="sp-ready" title={`Indexed: ${ready?.join(", ")}`}>
                <Zap size={13} /> Instant search on
                {instant.outdated ? (
                  <button className="sp-link" disabled={enabling} onClick={enable}>
                    update
                  </button>
                ) : (
                  <button className="sp-link" disabled={enabling} onClick={disable}>
                    turn off
                  </button>
                )}
              </span>
            )}
          </span>
          <span className="sp-keys">
            <span>
              <kbd>Enter</kbd> open
            </span>
            <span>
              <kbd>Ctrl</kbd>
              <kbd>Enter</kbd> show in folder
            </span>
            <span>
              <kbd>Esc</kbd> close
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
