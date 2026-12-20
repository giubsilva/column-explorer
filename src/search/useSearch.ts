// The search panel's state: the query and its options (saved), the results as they arrive,
// their grouping by type, the picked result and instant search. Split out of SearchPanel.tsx (step 5).
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errorText, type SearchKind, type SearchOnly } from "../lib/api";
import type { Entry, InstantStatus, SearchDone, SearchHit } from "../lib/types";
import { byLabel, extsOf, FILE_TYPES, typeOf } from "./fileTypes";
import { score, searchable, SHOWN } from "./searchText";

let nextSearch = 1;

/** Everything useSearch gives back. */
export type SearchState = ReturnType<typeof useSearch>;

export interface SearchOptions {
  /** The folder of the file pane: "This folder" searches it. */
  folder: string | null;
  showHidden: boolean;
  onToast: (msg: string) => void;
}

export function useSearch(p: SearchOptions) {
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
  /** Details for the picked result, kept with its path. */
  const [info, setInfo] = useState<{ path: string; entry: Entry } | null>(null);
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
  // These resets run during render, not in effects, so an old list or pick is never drawn.
  // Another group of results shown: start at its top.
  const viewKey = `${view.type}\n${view.ext}`;
  const [atFor, setAtFor] = useState(viewKey);
  if (atFor !== viewKey) {
    setAtFor(viewKey);
    setAt(0);
  }
  // Another search (the effect below starts it): drop the old results at once.
  const searchKey = [query, kind, only, types.join(), contents, p.showHidden].join("\n");
  const [resultsFor, setResultsFor] = useState(searchKey);
  if (resultsFor !== searchKey) {
    setResultsFor(searchKey);
    setHits([]);
    setDone(null);
    setAt(0);
    if (!query.trim()) setBusy(false);
  }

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
    if (!q) return;
    const t = setTimeout(() => {
      const id = nextSearch++;
      current.current = id;
      // Hits of the old search that came in before it was cancelled: drop them too.
      setHits([]);
      setDone(null);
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
  const entry = sel && !sel.cloud && info?.path === sel.path ? info.entry : null;
  useEffect(() => {
    if (!sel || sel.cloud) return;
    const path = sel.path;
    const t = setTimeout(
      () =>
        api
          .fileInfo(path)
          .then((e) => setInfo({ path, entry: e }))
          .catch(() => {}),
      120,
    );
    return () => clearTimeout(t);
  }, [sel?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    query,
    setQuery,
    kind,
    setKind,
    contents,
    setContents,
    only,
    setOnly,
    types,
    setTypes,
    typeMenu,
    setTypeMenu,
    view,
    setView,
    hits,
    done,
    busy,
    at,
    setAt,
    instant,
    enabling,
    setEnabling,
    entry,
    folderOk,
    input,
    list,
    panel,
    q,
    scored,
    counts,
    groups,
    sorted,
    typeLabel,
    sel,
  };
}
