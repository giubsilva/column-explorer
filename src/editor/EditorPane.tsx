// The editor tab (#4, decision 0014): one text file, its save button and status line.
// Loaded only when the first editor tab opens, together with CodeMirror.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { FolderOpen, Lock, Save, Search, TriangleAlert } from "lucide-react";
import type { EditorError, TextFile } from "../lib/types";
import { api } from "../lib/api";
import { baseName, parentOf, samePath } from "../lib/paths";
import { confirmDialog } from "../ui/ConfirmDialog";
import { createEditor, type CodeEditor } from "./cmEditor";
import { registerEditor, saveEditor, setDirty } from "./editorRegistry";
import { LANGUAGE_LABELS, languageOf } from "./editorLanguages";
import { asEditorError, editorErrorText, ENCODING_LABELS, readOnlyText } from "./editorText";

interface Props {
  paneId: string;
  path: string;
  /** The tab is on screen in the group that has the keyboard. */
  active: boolean;
  toast: (msg: string) => void;
  onFocus: () => void;
  onShowInFolder: (path: string) => void;
}

type Loaded = { status: "loading" } | { status: "error"; error: EditorError } | { status: "ready"; file: TextFile };

export function EditorPane({ paneId, path, active, toast, onFocus, onShowInFolder }: Props) {
  const name = baseName(path);
  const language = languageOf(path);
  const [loaded, setLoaded] = useState<Loaded>({ status: "loading" });
  const [allowDownload, setAllowDownload] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [dirty, setDirtyShown] = useState(false);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [tabMoves, setTabMoves] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditor | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  /** Size and change time from the last open or save: Rust compares them to find changes by other programs. */
  const versionRef = useRef<{ size: number; modified: number | null }>({ size: 0, modified: null });
  /** Another program changed or deleted the file while it is open. */
  const [onDisk, setOnDisk] = useState<
    { kind: "changed"; size: number; modified: number | null } | { kind: "deleted" } | null
  >(null);
  /** The user chose "Keep my version" after a delete: the next save makes the file again without asking. */
  const recreateRef = useRef(false);

  useEffect(() => {
    let alive = true;
    api
      .readTextFile(path, allowDownload)
      .then((file) => alive && setLoaded({ status: "ready", file }))
      .catch((e: unknown) => alive && setLoaded({ status: "error", error: asEditorError(e) }));
    return () => {
      alive = false;
    };
  }, [path, allowDownload, attempt]);

  const retry = (download = allowDownload) => {
    setLoaded({ status: "loading" });
    setAllowDownload(download);
    setAttempt((n) => n + 1);
  };

  // One CodeMirror view for each file read.
  useEffect(() => {
    if (loaded.status !== "ready" || !host.current) return;
    const file = loaded.file;
    versionRef.current = { size: file.size, modified: file.modified };
    const ed = createEditor({
      parent: host.current,
      text: file.text,
      language,
      readOnly: file.readOnly !== null,
      label: `Text of ${name}`,
      onDirty: (d) => {
        dirtyRef.current = d;
        setDirtyShown(d);
        setDirty(paneId, d);
      },
      onCursor: (line, col) => setCursor({ line, col }),
      onTabMovesFocus: setTabMoves,
    });
    editor.current = ed;
    return () => {
      ed.destroy();
      editor.current = null;
      // A new editor (after Reload) starts with Tab indenting again.
      setTabMoves(false);
    };
  }, [loaded, language, name, paneId]);

  useEffect(() => {
    if (active && loaded.status === "ready") editor.current?.focus();
  }, [active, loaded]);

  // Notice changes by other programs while the file is open: watch its folder (src-tauri/src/watch.rs),
  // then compare the file's size and change time with the last open or save.
  const checkDisk = useEffectEvent(async () => {
    if (savingRef.current) return;
    try {
      const info = await api.fileInfo(path);
      const v = versionRef.current;
      setOnDisk(
        info.size === v.size && info.modified === v.modified
          ? null
          : { kind: "changed", size: info.size, modified: info.modified },
      );
    } catch {
      setOnDisk({ kind: "deleted" });
    }
  });
  const folder = parentOf(path);
  const ready = loaded.status === "ready";
  useEffect(() => {
    if (!ready || !folder) return;
    api.watchFolders(paneId, [folder]).catch(() => {});
    const off = listen<string>("dir-changed", (ev) => {
      if (samePath(ev.payload, folder)) void checkDisk();
    });
    return () => {
      void off.then((f) => f());
      api.watchFolders(paneId, []).catch(() => {});
    };
  }, [ready, folder, paneId]);

  const clearDirty = () => {
    dirtyRef.current = false;
    setDirtyShown(false);
    setDirty(paneId, false);
  };
  const reload = () => {
    setOnDisk(null);
    recreateRef.current = false;
    clearDirty();
    retry();
  };
  const keepMine = () => {
    // Changed: take the new size and time as known, so a later change shows the bar again.
    if (onDisk?.kind === "changed") versionRef.current = { size: onDisk.size, modified: onDisk.modified };
    else recreateRef.current = true;
    setOnDisk(null);
  };

  /** Save; asks first when another program changed or deleted the file. Resolves true when saved. */
  const save = useEffectEvent(async (): Promise<boolean> => {
    const ed = editor.current;
    if (loaded.status !== "ready" || !ed || savingRef.current) return false;
    const file = loaded.file;
    if (file.readOnly) {
      toast(readOnlyText(file) ?? editorErrorText({ kind: "readOnly" }));
      return false;
    }
    const snap = ed.snapshot();
    savingRef.current = true;
    try {
      let overwrite = recreateRef.current;
      for (;;) {
        try {
          versionRef.current = await api.saveTextFile({
            path,
            text: snap.text,
            encoding: file.encoding,
            lineEnding: file.lineEnding,
            ...versionRef.current,
            overwrite,
          });
          snap.saved();
          recreateRef.current = false;
          setOnDisk(null);
          toast(`Saved ${name}.`);
          return true;
        } catch (e) {
          const err = asEditorError(e);
          if (overwrite || (err.kind !== "changed" && err.kind !== "missing")) {
            toast(editorErrorText(err));
            return false;
          }
          const ok = await confirmDialog(
            err.kind === "changed"
              ? {
                  title: `${name} was changed by another program`,
                  message:
                    "Another program saved this file after you opened it. If you replace it, the other program's changes are lost.",
                  confirmLabel: "Replace the file",
                  danger: true,
                }
              : {
                  title: `${name} isn't there any more`,
                  message: "Another program moved or deleted this file. Save your text as this file again?",
                  confirmLabel: "Save it again",
                },
          );
          if (!ok) return false;
          overwrite = true;
        }
      }
    } finally {
      savingRef.current = false;
    }
  });

  // The rest of the app reaches this editor through the registry: Ctrl+S, the save question on close.
  const saveFromRegistry = useEffectEvent(() => save());
  useEffect(
    () => registerEditor(paneId, { name, isDirty: () => dirtyRef.current, save: () => saveFromRegistry() }),
    [paneId, name],
  );

  const file = loaded.status === "ready" ? loaded.file : null;
  const roText = file && readOnlyText(file);
  const error = loaded.status === "error" ? loaded.error : null;
  const state = !file ? "" : file.readOnly ? "Read-only" : dirty ? "Unsaved changes" : "Saved";

  return (
    <section
      className={`pane editor-pane ${active ? "focused" : ""}`}
      aria-label={`Editor: ${name}`}
      onMouseDown={onFocus}
      onFocus={onFocus}
    >
      <header className="editor-header">
        <span className="editor-path" title={path}>
          {path}
        </span>
        <button disabled={!file} onClick={() => editor.current?.find()} title="Find (Ctrl+F)">
          <Search size={14} /> Find
        </button>
        <button onClick={() => onShowInFolder(path)} title="Show this file in a folder tab">
          <FolderOpen size={14} /> Show in folder
        </button>
        <button
          className="primary"
          disabled={!file || !!file.readOnly || !dirty}
          onClick={() => saveEditor(paneId)}
          title="Save (Ctrl+S)"
          aria-keyshortcuts="Control+S"
        >
          <Save size={14} /> Save
        </button>
      </header>
      {onDisk && (
        <div className="editor-bar warn" role="alert">
          <TriangleAlert size={15} />
          <span>
            {onDisk.kind === "changed"
              ? `${name} was changed by another program.${dirty ? " Reload discards your unsaved changes." : ""}`
              : `${name} was moved or deleted by another program. Save to make it again here.`}
          </span>
          {onDisk.kind === "changed" && <button onClick={reload}>Reload</button>}
          <button onClick={keepMine}>Keep my version</button>
        </div>
      )}
      {roText && (
        <div className="editor-bar" role="status">
          <Lock size={15} />
          <span>{roText}</span>
          {file?.readOnly === "attribute" ? (
            <button onClick={() => void api.showProperties(path).catch(() => {})}>Properties</button>
          ) : (
            <button onClick={() => void api.open(path).catch(() => {})}>Open in default app</button>
          )}
        </div>
      )}
      {loaded.status === "loading" && <div className="editor-message">Opening {name}…</div>}
      {error && (
        <div className="editor-message" role="alert">
          <p>{editorErrorText(error)}</p>
          <div className="editor-message-actions">
            {error.kind === "cloud" && (
              <button className="primary" onClick={() => retry(true)}>
                Download and open
              </button>
            )}
            {(error.kind === "io" || error.kind === "missing") && <button onClick={() => retry()}>Try again</button>}
            {error.kind !== "missing" && error.kind !== "notFile" && (
              <button onClick={() => void api.open(path).catch(() => {})}>Open in default app</button>
            )}
          </div>
        </div>
      )}
      <div className="editor-host" ref={host} hidden={!file} />
      {file && (
        <footer className="editor-status">
          <span className="editor-state">{state}</span>
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span>{ENCODING_LABELS[file.encoding]}</span>
          <span
            title={
              file.mixedLineEndings
                ? `This file had both CRLF and LF line endings. Saving uses ${file.lineEnding.toUpperCase()} on every line.`
                : undefined
            }
          >
            {file.lineEnding.toUpperCase()}
            {file.mixedLineEndings && " (mixed)"}
          </span>
          <span aria-live="polite" title={tabMoves ? "Press Ctrl+M to make Tab indent again." : undefined}>
            {tabMoves && "Tab moves focus"}
          </span>
          <span>{LANGUAGE_LABELS[language]}</span>
        </footer>
      )}
    </section>
  );
}
