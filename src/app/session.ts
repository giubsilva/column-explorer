import type { PaneModel, ShellInfo, TabGroup } from "../lib/types";

/** The tabs, split and names, saved between runs (Settings → Reopen my tabs). */
export interface SavedSession {
  groups: TabGroup[];
  focused: string;
  split: number;
}

const KEY = "session";
const OWNER = "sessionOwner";
const me = `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let owner = false;

/**
 * Only the first window restores and saves the session. A second window (say, Win+E
 * while the app is open) starts fresh, so it doesn't duplicate every tab and terminal
 * or overwrite the first window's saved tabs.
 */
export function claimSession(): boolean {
  try {
    const cur = JSON.parse(localStorage.getItem(OWNER) ?? "null") as { id: string; at: number } | null;
    if (cur && cur.id !== me && Date.now() - cur.at < 6000) return false;
  } catch {
    /* unreadable: take it */
  }
  owner = true;
  const beat = () => localStorage.setItem(OWNER, JSON.stringify({ id: me, at: Date.now() }));
  beat();
  setInterval(beat, 2000);
  window.addEventListener("beforeunload", () => {
    try {
      const cur = JSON.parse(localStorage.getItem(OWNER) ?? "null") as { id?: unknown } | null;
      if (cur?.id === me) localStorage.removeItem(OWNER);
    } catch {
      /* ignore */
    }
  });
  return true;
}

export function saveSession(s: SavedSession) {
  if (owner) localStorage.setItem(KEY, JSON.stringify(s));
}

/** The saved session, with terminals whose shell no longer exists (say, a removed WSL distro) dropped. */
/** The session never holds file text: an editor tab is saved as its path. */
/** `shells`: null when the shell list isn't known yet (terminals are then all kept). */
export function loadSession(shells: ShellInfo[] | null): SavedSession | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedSession | null;
    if (!s || !Array.isArray(s.groups)) return null;
    // Editor tabs come back by path only; the text is read from the file again (#4).
    const ok = (p: PaneModel) =>
      typeof p?.id === "string" &&
      (p.kind === "explorer" || p.kind === "editor"
        ? typeof p.path === "string"
        : p.kind === "terminal" &&
          typeof p.shell?.id === "string" &&
          (!shells || shells.some((x) => x.id === p.shell.id)));
    const groups = s.groups
      .map((g) => {
        const tabs = (g.tabs ?? []).filter(ok);
        return { ...g, tabs, active: tabs.some((t) => t.id === g.active) ? g.active : tabs[0]?.id };
      })
      .filter((g) => g.tabs.length)
      .slice(0, 2);
    if (!groups.length) return null;
    return {
      groups,
      focused: groups.some((g) => g.id === s.focused) ? s.focused : groups[0].id,
      split: typeof s.split === "number" ? Math.max(0.15, Math.min(0.85, s.split)) : 0.5,
    };
  } catch {
    return null;
  }
}
