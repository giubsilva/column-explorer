import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { listen } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";
import { CornerDownLeft, FolderOpen, Rows2, Square, SquarePlus, X } from "lucide-react";
import type { ShellInfo, TabColor } from "../lib/types";
import { api, errorText } from "../lib/api";
import { schemeTheme } from "./terminalSchemes";
import { cdCommand, parseTitle, type TermInfo } from "./termTitle";
import { ShellIcon, TAB_COLORS } from "../app/TabBar";

interface Props {
  shell: ShellInfo;
  cwd: string;
  /** Header name (the same as the tab's). */
  title: string;
  color?: TabColor;
  scheme?: string;
  /** Add the prompt hook that reports the folder and running command (PowerShell, Command Prompt). */
  integrate: boolean;
  active: boolean;
  /** The pane's tab is on screen (terminals in hidden tabs keep running). */
  visible: boolean;
  theme: "light" | "dark";
  /** The folder shown in the file pane that "cd here" would use, if there is one. */
  paneFolder: string | null;
  /** Show the terminal's folder in a file pane. */
  onShowFolder: (path: string) => void;
  onInfo: (info: TermInfo) => void;
  /** Another terminal like this one, in a new tab / in the other half of the split. */
  onNewTab: (cwd: string) => void;
  onSplit: (cwd: string) => void;
  toast: (msg: string) => void;
  onFocus: () => void;
  onClose: () => void;
}

function decode(b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** "file://host/C:/x" (OSC 7) → "C:\x". */
function fileUrlPath(url: string): string | undefined {
  const m = /^file:\/\/[^/]*(\/.*)$/.exec(url);
  if (!m) return undefined;
  const p = decodeURIComponent(m[1]);
  return /^\/[A-Za-z]:/.test(p) ? p.slice(1).replace(/\//g, "\\") : undefined;
}

/** A real shell (PowerShell, Command Prompt or WSL Linux) running inside the app. */
export function TerminalPane(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const termId = useRef<number | null>(null);
  const [info, setInfo] = useState<TermInfo>({});
  const infoRef = useRef<TermInfo>({});
  const [exited, setExited] = useState(false);
  // The terminal's listeners live for the whole session; this always calls the latest p.onInfo.
  const onInfo = useEffectEvent((info: TermInfo) => p.onInfo(info));

  useEffect(() => {
    const t = new Terminal({
      fontFamily: '"Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: schemeTheme(p.scheme, p.theme),
    });
    const f = new FitAddon();
    t.loadAddon(f);
    t.open(host.current!);
    f.fit();
    term.current = t;
    fit.current = f;

    let disposed = false;
    const unlisten: Array<() => void> = [];

    const report = (next: TermInfo) => {
      infoRef.current = next;
      setInfo(next);
      onInfo(next);
    };
    // Titles the shell or a program sets (OSC 0 / OSC 2).
    const onTitle = t.onTitleChange((title) => {
      const next = parseTitle(title, p.shell);
      report({ ...next, cwd: next.cwd ?? infoRef.current.cwd });
    });
    // Folder reports some shells send: OSC 7 (file URL) and OSC 9;9 (Windows Terminal style).
    const osc7 = t.parser.registerOscHandler(7, (data) => {
      const cwd = fileUrlPath(data);
      if (cwd) report({ ...infoRef.current, cwd });
      return true;
    });
    const osc9 = t.parser.registerOscHandler(9, (data) => {
      if (!data.startsWith("9;")) return false;
      const cwd = data.slice(2).replace(/^"|"$/g, "");
      if (cwd) report({ ...infoRef.current, cwd });
      return true;
    });
    // App shortcuts that shouldn't reach the shell: Shift+F2 (rename tab), Ctrl+` (new terminal).
    t.attachCustomKeyEventHandler((e) => !((e.key === "F2" && e.shiftKey) || (e.ctrlKey && e.code === "Backquote")));

    const startFailed = (e: unknown) => t.write(`\x1b[31mCouldn't start ${p.shell.label}: ${errorText(e)}\x1b[0m\r\n`);
    void (async () => {
      unlisten.push(
        await listen<{ id: number; data: string }>("term-data", (ev) => {
          if (ev.payload.id === termId.current) t.write(decode(ev.payload.data));
        }),
      );
      unlisten.push(
        await listen<number>("term-exit", (ev) => {
          if (ev.payload === termId.current) {
            t.write("\r\n\x1b[90m[The shell has ended. Close this pane or open a new terminal.]\x1b[0m\r\n");
            setExited(true);
            report({ ...infoRef.current, idle: false });
          }
        }),
      );
      try {
        const newId = await api.termSpawn(p.shell.id, p.cwd, t.cols, t.rows, p.integrate);
        if (disposed) {
          // The pane closed while the shell started: stop it. It may have ended already.
          api.termKill(newId).catch(() => {});
          return;
        }
        termId.current = newId;
      } catch (e) {
        startFailed(e);
      }
    })().catch(startFailed);

    const onData = t.onData((d) => termId.current != null && api.termWrite(termId.current, d).catch(() => {}));
    const onResize = t.onResize(
      ({ cols, rows }) => termId.current != null && api.termResize(termId.current, cols, rows).catch(() => {}),
    );
    const ro = new ResizeObserver(() => {
      try {
        f.fit();
      } catch {
        /* hidden */
      }
    });
    ro.observe(host.current!);

    return () => {
      disposed = true;
      ro.disconnect();
      onData.dispose();
      onResize.dispose();
      onTitle.dispose();
      osc7.dispose();
      osc9.dispose();
      unlisten.forEach((u) => u());
      // The shell may have ended already: nothing to do then.
      if (termId.current != null) api.termKill(termId.current).catch(() => {});
      t.dispose();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (term.current) term.current.options.theme = schemeTheme(p.scheme, p.theme);
  }, [p.theme, p.scheme]);

  // Refit and focus when the tab comes back or this pane gains focus.
  useEffect(() => {
    if (!p.visible) return;
    requestAnimationFrame(() => {
      try {
        fit.current?.fit();
      } catch {
        /* not laid out yet */
      }
      if (p.active) term.current?.focus();
    });
  }, [p.visible, p.active]);

  const cwd = info.cwd ?? p.cwd;
  const cd = p.paneFolder ? cdCommand(p.shell, p.paneFolder) : undefined;
  // Only type into the shell while it waits at its prompt, never into a running program.
  const canCd = !!cd && !exited && info.idle === true;
  const cdTitle = !p.paneFolder
    ? "No folder pane open"
    : !cd
      ? `${p.shell.label} can't go to this folder`
      : p.shell.kind === "linux"
        ? "Not available in Linux terminals yet (the app can't tell when a command is running)"
        : info.idle !== true
          ? exited
            ? "The shell has ended"
            : "Available when the terminal is waiting at its prompt (nothing running)"
          : `cd to ${p.paneFolder}`;
  const accent = p.color ? TAB_COLORS[p.color] : undefined;
  // Force stop: for programs that ignore Ctrl+C. Linux shells handle Ctrl+C themselves.
  const canStop = !exited && p.shell.kind !== "linux" && info.idle !== true;
  const stop = async () => {
    if (termId.current == null) return;
    try {
      const n = await api.termStopChildren(termId.current);
      p.toast(
        n
          ? `Stopped ${n === 1 ? "the running program" : `${n} running processes`}.`
          : "Nothing is running in this terminal.",
      );
      term.current?.focus();
    } catch (e) {
      p.toast(errorText(e));
    }
  };

  return (
    <section
      className={`pane terminal-pane ${p.active ? "focused" : ""}`}
      style={accent ? { boxShadow: `inset 0 2px 0 ${accent}` } : undefined}
      onMouseDown={p.onFocus}
    >
      <header className="terminal-header">
        <ShellIcon kind={p.shell.kind} ssh={info.ssh} />
        <span className="terminal-title">{p.title}</span>
        <span className="terminal-cwd">{cwd}</span>
        {exited && <span className="terminal-ended">ended</span>}
        <button className="tool-btn" onClick={() => p.onShowFolder(cwd)} title={`Show ${cwd} in the file pane`}>
          <FolderOpen size={14} />
          <span>Show folder</span>
        </button>
        <button
          className="tool-btn"
          disabled={!canCd}
          onClick={() => {
            if (canCd && termId.current != null) {
              api.termWrite(termId.current, cd).catch(() => {});
              term.current?.focus();
            }
          }}
          title={cdTitle}
        >
          <CornerDownLeft size={14} />
          <span>cd here</span>
        </button>
        {canStop && (
          <button
            className="tool-btn stop-btn"
            onClick={stop}
            title="Force-stop the program running here, when Ctrl+C doesn't work (the shell stays open)"
          >
            <Square size={12} />
            <span>Stop</span>
          </button>
        )}
        <span className="header-sep" />
        <button
          className="tool-btn icon"
          onClick={() => p.onNewTab(cwd)}
          title={`New ${p.shell.label} tab here (Ctrl+Shift+\`)`}
        >
          <SquarePlus size={14} />
        </button>
        <button
          className="tool-btn icon"
          onClick={() => p.onSplit(cwd)}
          title={`New ${p.shell.label} in split screen (Ctrl+\`)`}
        >
          <Rows2 size={14} />
        </button>
        <button className="tool-btn icon" onClick={p.onClose} title="Close terminal">
          <X size={14} />
        </button>
      </header>
      <div className="terminal-host" ref={host} />
    </section>
  );
}
