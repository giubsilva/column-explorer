import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaneModel, ShellInfo, TabGroup } from "../lib/types";

// session.ts keeps "is this window the owner" in module state, so each test loads a fresh copy.
const load = async () => {
  vi.resetModules();
  return import("./session");
};

const pwsh: ShellInfo = { id: "powershell", label: "PowerShell", kind: "powershell" };
const ubuntu: ShellInfo = { id: "wsl:Ubuntu", label: "Ubuntu", kind: "linux" };
const folder = (id: string, path = "C:\\Users\\Sam"): PaneModel => ({ id, kind: "explorer", base: path, path });
const term = (id: string, shell: ShellInfo): PaneModel => ({ id, kind: "terminal", shell, cwd: "C:\\" });
const group = (id: string, tabs: PaneModel[], active = tabs[0]?.id ?? ""): TabGroup => ({ id, tabs, active });
const store = (value: unknown) => localStorage.setItem("session", JSON.stringify(value));

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("loadSession", () => {
  it("gives null when nothing is saved or the data is damaged", async () => {
    const { loadSession } = await load();
    expect(loadSession(null)).toBeNull();
    localStorage.setItem("session", "{not json");
    expect(loadSession(null)).toBeNull();
    store({ groups: "x" });
    expect(loadSession(null)).toBeNull();
  });

  it("drops terminals whose shell is gone, and keeps folders", async () => {
    const { loadSession } = await load();
    store({ groups: [group("g1", [folder("a"), term("b", ubuntu), term("c", pwsh)], "b")], focused: "g1", split: 0.5 });
    const s = loadSession([pwsh])!;
    expect(s.groups[0].tabs.map((t) => t.id)).toEqual(["a", "c"]);
    // The active tab was dropped, so the first tab becomes active.
    expect(s.groups[0].active).toBe("a");
  });

  it("keeps every terminal while the shell list is not known yet", async () => {
    const { loadSession } = await load();
    store({ groups: [group("g1", [term("b", ubuntu)])], focused: "g1", split: 0.5 });
    expect(loadSession(null)!.groups[0].tabs).toHaveLength(1);
  });

  it("drops damaged tabs and empty groups, and keeps at most two groups", async () => {
    const { loadSession } = await load();
    store({
      groups: [
        group("g1", [{ id: "x", kind: "explorer" } as unknown as PaneModel]),
        group("g2", [folder("a")]),
        group("g3", [folder("b")]),
        group("g4", [folder("c")]),
      ],
      focused: "g1",
      split: 0.5,
    });
    const s = loadSession(null)!;
    expect(s.groups.map((g) => g.id)).toEqual(["g2", "g3"]);
    // The focused group was dropped, so the first group gets the focus.
    expect(s.focused).toBe("g2");
  });

  it("keeps the split between 15% and 85%", async () => {
    const { loadSession } = await load();
    store({ groups: [group("g1", [folder("a")])], focused: "g1", split: 0.99 });
    expect(loadSession(null)!.split).toBe(0.85);
    store({ groups: [group("g1", [folder("a")])], focused: "g1", split: 0 });
    expect(loadSession(null)!.split).toBe(0.15);
    store({ groups: [group("g1", [folder("a")])], focused: "g1" });
    expect(loadSession(null)!.split).toBe(0.5);
  });

  it("gives null when no tab is left", async () => {
    const { loadSession } = await load();
    store({ groups: [group("g1", [term("b", ubuntu)])], focused: "g1", split: 0.5 });
    expect(loadSession([pwsh])).toBeNull();
  });
});

describe("claimSession and saveSession", () => {
  const session = { groups: [group("g1", [folder("a")])], focused: "g1", split: 0.5 };

  it("saves only in the window that owns the session", async () => {
    const { saveSession } = await load();
    saveSession(session);
    expect(localStorage.getItem("session")).toBeNull();
  });

  it("lets the first window own the session and save it", async () => {
    const { claimSession, saveSession } = await load();
    expect(claimSession()).toBe(true);
    saveSession(session);
    expect(JSON.parse(localStorage.getItem("session")!)).toEqual(session);
  });

  it("refuses a second window while the first is still running", async () => {
    localStorage.setItem("sessionOwner", JSON.stringify({ id: "other", at: Date.now() }));
    const { claimSession } = await load();
    expect(claimSession()).toBe(false);
  });

  it("takes over from a window that stopped more than 6 seconds ago", async () => {
    localStorage.setItem("sessionOwner", JSON.stringify({ id: "other", at: Date.now() - 7000 }));
    const { claimSession } = await load();
    expect(claimSession()).toBe(true);
  });

  it("keeps its claim fresh while it runs", async () => {
    const { claimSession } = await load();
    claimSession();
    const first = JSON.parse(localStorage.getItem("sessionOwner")!) as { at: number };
    vi.advanceTimersByTime(2000);
    const later = JSON.parse(localStorage.getItem("sessionOwner")!) as { at: number };
    expect(later.at).toBeGreaterThan(first.at);
  });
});
