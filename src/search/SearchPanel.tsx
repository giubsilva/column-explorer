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
import { api, errorText, type SearchKind } from "../lib/api";
import { baseName } from "../lib/paths";
import type { SearchHit } from "../lib/types";
import { Preview } from "../explorer/Preview";
import { FILE_TYPES } from "./fileTypes";
import { ENGINE_LABEL, SHOWN } from "./searchText";
import { useSearch } from "./useSearch";
import { SearchResults } from "./SearchResults";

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
  const s = useSearch({ folder: p.folder, showHidden: p.showHidden, onToast: p.onToast });
  const {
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
    setView,
    hits,
    done,
    busy,
    setAt,
    instant,
    enabling,
    setEnabling,
    entry,
    folderOk,
    input,
    panel,
    q,
    sorted,
    sel,
  } = s;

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
              aria-label="Search for"
              placeholder={contents ? "Search names and text inside files…" : "Search files and folders…"}
              onChange={(e) => setQuery(e.target.value)}
            />
            {busy && <span className="sp-spin" role="img" aria-label="Searching" />}
            {query && (
              <button
                className="sp-clear"
                title="Clear"
                aria-label="Clear search"
                onClick={() => (setQuery(""), input.current?.focus())}
              >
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
          <SearchResults s={s} chosen={chosen} onOpen={open} />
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
