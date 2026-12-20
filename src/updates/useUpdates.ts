// Update notices (#2): checks, the footer bar, install. Decision 0012.
// Rust does the network work (lib/api.ts); this hook decides what the user sees.
import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api, errorText } from "../lib/api";
import { stored } from "../lib/storage";
import type { UpdateInfo } from "../lib/types";
import { confirmDialog } from "../ui/ConfirmDialog";
import { confirmCloseAllEditors } from "../editor/editorRegistry";
import { checkDue, justUpdated } from "./updatePolicy";

/** What the footer bar shows. */
export type UpdateBarState = "none" | "available" | "downloading" | "error" | "updated";
/** What the last check found, for Settings → Updates. */
export type CheckResult = "update" | "none" | "failed";

// Saved settings. The keys are listed in docs/architecture.md.
const KEY_ON = "updateChecks";
const KEY_LAST = "updateLastCheck";
const KEY_SKIPPED = "updateSkipped";
const KEY_NOTES = "updateNotes";
const KEY_LAST_RUN = "lastRunVersion";
const save = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

/** Wait after start-up, so a check never slows the first folder. */
const START_DELAY = 5000;
/** With "Keep ready in the background" the app runs for days: look again each hour if a check is due. */
const HOUR = 60 * 60 * 1000;

/** Only the main window checks by itself. Windows from "Open in new window" check only when asked. */
function isMainWindow(): boolean {
  try {
    return getCurrentWindow().label === "main";
  } catch {
    return true; // Tests have no Tauri window.
  }
}

export interface Updates {
  bar: UpdateBarState;
  /** The newer version the last check found. */
  found: UpdateInfo | null;
  /** Download progress in percent; null when the size is unknown. */
  progress: number | null;
  error: string | null;
  checking: boolean;
  result: CheckResult | null;
  checkError: string | null;
  lastCheck: number | null;
  auto: boolean;
  skipped: string | null;
  /** This app's version. */
  current: string | null;
  /** The notes in the open "What's new" dialog; null when it is closed. */
  notes: UpdateInfo | null;
  checkNow: () => void;
  install: () => void;
  cancel: () => void;
  later: () => void;
  skip: () => void;
  dismiss: () => void;
  setAuto: (on: boolean) => void;
  showNotes: () => void;
  closeNotes: () => void;
}

export function useUpdates(): Updates {
  const [bar, setBar] = useState<UpdateBarState>("none");
  const [found, setFound] = useState<UpdateInfo | null>(null);
  const [progress, setProgress] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [lastCheck, setLastCheck] = useState(() => stored<number | null>(KEY_LAST, null));
  const [auto, setAutoState] = useState(() => stored(KEY_ON, true));
  const [skipped, setSkipped] = useState(() => stored<string | null>(KEY_SKIPPED, null));
  const [current, setCurrent] = useState<string | null>(null);
  const [notes, setNotes] = useState<UpdateInfo | null>(null);
  // The notes of the version that was just installed, saved before the restart.
  const [installedNotes, setInstalledNotes] = useState<UpdateInfo | null>(null);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setChecking(true);
    try {
      const info = await api.updateCheck();
      const now = Date.now();
      save(KEY_LAST, now);
      setLastCheck(now);
      setFound(info);
      setResult(info ? "update" : "none");
      setCheckError(null);
      const offer = info != null && info.version !== stored<string | null>(KEY_SKIPPED, null);
      setBar((b) => (b === "downloading" ? b : offer ? "available" : b === "available" ? "none" : b));
    } catch (e) {
      setResult("failed");
      setCheckError(errorText(e));
    } finally {
      busy.current = false;
      setChecking(false);
    }
  }, []);

  // This version, and the one-time "Updated" note at the first start of a new version.
  useEffect(() => {
    const main = isMainWindow();
    api
      .appInfo()
      .then((info) => {
        setCurrent(info.version);
        if (!main) return;
        if (justUpdated(stored<string | null>(KEY_LAST_RUN, null), info.version)) {
          const saved = stored<UpdateInfo | null>(KEY_NOTES, null);
          setInstalledNotes(saved?.version === info.version ? saved : { version: info.version, notes: "" });
          setBar("updated");
        }
        save(KEY_LAST_RUN, info.version);
      })
      .catch(() => {}); // Without the version, only the "Updated" note is missing.
  }, []);

  // Automatic checks: a while after start-up, then at most once a day.
  useEffect(() => {
    if (!isMainWindow()) return;
    const tick = () => {
      if (checkDue(stored(KEY_ON, true), stored<number | null>(KEY_LAST, null), Date.now())) void check();
    };
    const first = window.setTimeout(tick, START_DELAY);
    const every = window.setInterval(tick, HOUR);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [check]);

  useEffect(() => {
    const off = listen<{ downloaded: number; total: number | null }>("update-progress", (ev) => {
      const { downloaded, total } = ev.payload;
      setProgress(total ? Math.min(100, Math.floor((downloaded * 100) / total)) : null);
    });
    return () => void off.then((f) => f());
  }, []);

  const install = useCallback(async () => {
    if (!found) return;
    // The restart closes every tab: ask about unsaved text in editor tabs first (#4).
    if (!(await confirmCloseAllEditors())) return;
    const open = await api.termCount().catch(() => 0);
    if (open > 0) {
      const one = open === 1;
      const what = one ? "1 open terminal" : `${open} open terminals`;
      const ok = await confirmDialog({
        title: `Close ${what} to update?`,
        message:
          `Installing restarts Column Explorer. The ${what} will close, and anything running in ` +
          `${one ? "it" : "them"} stops. With "Reopen my tabs" on, ${one ? "it reopens" : "they reopen"} ` +
          `in ${one ? "its" : "their"} last folder.`,
        confirmLabel: "Install and restart",
      });
      if (!ok) return;
    }
    // The notes are shown again after the restart, without asking GitHub.
    save(KEY_NOTES, found);
    setNotes(null);
    setError(null);
    setProgress(0);
    setBar("downloading");
    try {
      await api.updateInstall(); // On success the app closes before this returns.
    } catch (e) {
      const text = errorText(e);
      if (text === "cancelled") {
        setBar("available");
      } else {
        setError(text);
        setBar("error");
      }
    }
  }, [found]);

  return {
    bar,
    found,
    progress,
    error,
    checking,
    result,
    checkError,
    lastCheck,
    auto,
    skipped,
    current,
    notes,
    checkNow: () => void check(),
    install: () => void install(),
    cancel: () => void api.updateCancel().catch(() => {}),
    later: () => setBar("none"),
    skip: () => {
      if (found) {
        save(KEY_SKIPPED, found.version);
        setSkipped(found.version);
      }
      setBar("none");
    },
    dismiss: () => setBar("none"),
    setAuto: (on) => {
      save(KEY_ON, on);
      setAutoState(on);
    },
    showNotes: () => setNotes(bar === "updated" ? installedNotes : found),
    closeNotes: () => setNotes(null),
  };
}
