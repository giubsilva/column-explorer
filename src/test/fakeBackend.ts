// A fake Rust side for screen tests: a small made-up file system in memory.
// It answers the app's Tauri commands through Tauri's own test mock (mockIPC),
// so the app code runs unchanged and nothing touches the real disk.
import { mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import type { InvokeArgs } from "@tauri-apps/api/core";
import type { AppInfo, EditorError, Entry, SavedText, SidebarSources, TextFile } from "../lib/types";

export const HOME = "C:\\Users\\Sam";

type Args = Record<string, unknown>;
export interface Call {
  cmd: string;
  args: Args;
}

/**
 * Fails a command the way the Rust side does. A Tauri command that returns `Err(String)`
 * rejects with that text, not with an Error object, and the app shows the text as it is.
 */
export function rustError(message: string): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- Tauri rejects with the Rust error's text.
  throw message;
}

/** Fails an editor command the way the Rust side does: `Err(EditorError)` rejects with that object. */
export function editorError(error: EditorError): never {
  // eslint-disable-next-line @typescript-eslint/only-throw-error -- Tauri rejects with the Rust error's value.
  throw error;
}

/** What `read_text_file` answers for an existing file, unless a test sets another answer. */
export const SAMPLE_TEXT_FILE: TextFile = {
  text: "Sample text.",
  encoding: "utf8",
  lineEnding: "crlf",
  mixedLineEndings: false,
  size: 12,
  modified: Date.UTC(2026, 0, 15),
  readOnly: null,
};

const key = (p: string) => p.toLowerCase().replace(/[\\/]+$/, "");
const parent = (p: string) => p.slice(0, p.lastIndexOf("\\")) || p;
const nameOf = (p: string) => p.slice(p.lastIndexOf("\\") + 1);

function entry(path: string, isDir: boolean): Entry {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  return {
    name,
    path,
    isDir,
    size: isDir ? 0 : 1024,
    modified: Date.UTC(2026, 0, 15),
    created: Date.UTC(2026, 0, 1),
    hidden: false,
    extension: !isDir && dot > 0 ? name.slice(dot + 1).toLowerCase() : null,
    sync: null,
  };
}

export class FakeBackend {
  /** Every command the app sent, in order. */
  readonly calls: Call[] = [];
  /** Commands that the fake does not know. A test can check that it stays empty. */
  readonly unknown: string[] = [];
  private items = new Map<string, Entry>();
  /** Answers that a test sets for one command, before the built-in answer. */
  readonly answers = new Map<string, (args: Args) => unknown>();

  constructor(paths: string[]) {
    for (const p of [HOME, ...paths]) this.add(p);
  }

  /** Adds a file or folder and every folder above it. A path that ends with "\" is a folder. */
  add(path: string) {
    const isDir = path.endsWith("\\") || !nameOf(path).includes(".");
    const clean = path.replace(/\\+$/, "");
    for (let p = parent(clean); p.includes("\\") && !this.items.has(key(p)); p = parent(p)) {
      this.items.set(key(p), entry(p, true));
    }
    this.items.set(key(clean), entry(clean, isDir));
  }

  exists(path: string) {
    return this.items.has(key(path));
  }

  list(dir: string): Entry[] {
    const k = key(dir);
    return [...this.items.values()].filter((e) => key(parent(e.path)) === k && key(e.path) !== k);
  }

  callsOf(cmd: string): Args[] {
    return this.calls.filter((c) => c.cmd === cmd).map((c) => c.args);
  }

  private remove(path: string) {
    const k = key(path);
    for (const p of [...this.items.keys()]) if (p === k || p.startsWith(k + "\\")) this.items.delete(p);
  }

  private rename(path: string, newName: string) {
    const to = `${parent(path)}\\${newName}`;
    if (this.exists(to) && key(to) !== key(path)) rustError(`"${newName}" already exists here.`);
    const moved = [...this.items.values()].filter(
      (e) => key(e.path) === key(path) || key(e.path).startsWith(key(path) + "\\"),
    );
    for (const e of moved) {
      this.items.delete(key(e.path));
      const p = to + e.path.slice(path.length);
      this.items.set(key(p), { ...e, path: p, name: nameOf(p) });
    }
    return to;
  }

  /** Like the Rust paste: never overwrites ("name - Copy.ext"); a move removes the original. */
  private paste(path: string, dest: string, cut: boolean) {
    const name = nameOf(path);
    let to = `${dest}\\${name}`;
    if (this.exists(to)) {
      const dot = name.lastIndexOf(".");
      to = dot > 0 ? `${dest}\\${name.slice(0, dot)} - Copy${name.slice(dot)}` : `${dest}\\${name} - Copy`;
    }
    const tree = [...this.items.values()].filter(
      (e) => key(e.path) === key(path) || key(e.path).startsWith(key(path) + "\\"),
    );
    for (const e of tree) {
      const p = to + e.path.slice(path.length);
      this.items.set(key(p), { ...e, path: p, name: nameOf(p) });
    }
    if (cut) this.remove(path);
    return to;
  }

  handle(cmd: string, args: Args): unknown {
    this.calls.push({ cmd, args });
    const answer = this.answers.get(cmd);
    if (answer) return answer(args);
    switch (cmd) {
      case "list_dir": {
        const path = args.path as string;
        if (!this.exists(path) && !/^[a-z]:\\?$/i.test(path)) rustError("The system cannot find the path specified.");
        return this.list(path).filter((e) => args.showHidden || !e.hidden);
      }
      case "quick_access":
        return [{ label: "Home", path: HOME }];
      case "sidebar_sources":
        return {
          cloud: [],
          drives: [
            { label: "Local Disk (C:)", path: "C:\\", kind: "drive" },
            { label: "Photos (V:)", path: "V:\\", kind: "network", remote: "\\\\nas\\photos" },
          ],
          linux: [],
        } satisfies SidebarSources;
      case "file_info":
        return this.items.get(key(args.path as string)) ?? entry(args.path as string, false);
      case "read_text_preview":
        return "Sample text.";
      case "read_text_file":
        return this.exists(args.path as string) ? SAMPLE_TEXT_FILE : editorError({ kind: "missing" });
      case "save_text_file": {
        const request = args.request as { text: string };
        return { size: request.text.length, modified: Date.UTC(2026, 0, 16) } satisfies SavedText;
      }
      case "create_folder": {
        const dir = args.parent as string;
        let p = `${dir}\\${args.name as string}`;
        for (let n = 2; this.exists(p); n++) p = `${dir}\\${args.name as string} (${n})`;
        this.add(p + "\\");
        return p;
      }
      case "rename_path":
        return this.rename(args.path as string, args.newName as string);
      case "delete_to_trash":
      case "delete_permanently":
        for (const p of args.paths as string[]) this.remove(p);
        return null;
      case "paste_items":
        return (args.paths as string[]).map((p) => this.paste(p, args.dest as string, args.cut as boolean));
      case "instant_search_status":
        return { state: "off", installed: false, outdated: false, drives: [], message: null };
      case "initial_path":
      case "startup_done":
      case "shown_done":
        return null;
      case "list_shells":
      case "shell_menu_items":
        return [];
      case "hotkey_status":
        return false;
      case "memory_use":
        return { bytes: 0, processes: 1 };
      case "shell_icon":
      case "shell_thumbnail":
      case "app_icon":
        return "";
      case "show_properties":
      case "set_unsaved":
      case "close_answered":
      case "set_keep_ready":
      case "watch_folders":
      case "search_start":
      case "search_cancel":
      case "open_feedback":
      case "update_check":
      case "update_cancel":
      case "open_release_notes":
        return null;
      case "update_install":
        return rustError("Downloaded and checked. A development build doesn't install updates.");
      case "term_count":
        return 0;
      case "app_info":
        return { version: "0.4.0", windows: "Windows 11 25H2 (build 26100.1)" } satisfies AppInfo;
      default:
        this.unknown.push(cmd);
        return null;
    }
  }
}

/** Starts a fake backend for one test. Call it before rendering the app. */
export function fakeBackend(paths: string[] = []): FakeBackend {
  const fake = new FakeBackend(paths);
  mockConvertFileSrc("windows");
  mockIPC((cmd: string, payload?: InvokeArgs) => fake.handle(cmd, (payload ?? {}) as Args), { shouldMockEvents: true });
  return fake;
}
