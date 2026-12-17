import { describe, expect, it, vi } from "vitest";
import { pressKeys, SHORTCUTS } from "./shortcuts";

describe("SHORTCUTS", () => {
  it("has a group, a label and keys for each entry", () => {
    for (const s of SHORTCUTS) {
      expect(s.group).not.toBe("");
      expect(s.label).not.toBe("");
      expect(s.keys.length).toBeGreaterThan(0);
    }
  });

  it("has no label twice in one group", () => {
    const seen = new Set<string>();
    for (const s of SHORTCUTS) {
      const id = `${s.group}/${s.label}`;
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
    }
  });

  it("never replays the same key press for two entries", () => {
    const seen = new Map<string, string>();
    for (const s of SHORTCUTS) {
      if (!s.run) continue;
      const r = s.run;
      const id = [r.key.toLowerCase(), r.code ?? "", !!r.ctrl, !!r.shift, !!r.alt].join("|");
      expect(seen.get(id), `${s.label} and ${seen.get(id)}`).toBeUndefined();
      seen.set(id, s.label);
    }
  });
});

describe("pressKeys", () => {
  const capture = () => {
    const events: KeyboardEvent[] = [];
    const on = (e: KeyboardEvent) => events.push(e);
    window.addEventListener("keydown", on);
    return { events, stop: () => window.removeEventListener("keydown", on) };
  };

  it("sends a key press with the right modifier keys and code", () => {
    const c = capture();
    pressKeys({ key: "t", ctrl: true });
    pressKeys({ key: "F5" });
    pressKeys({ key: "\\", code: "Backslash", ctrl: true, shift: true });
    c.stop();
    expect(c.events.map((e) => [e.key, e.code, e.ctrlKey, e.shiftKey, e.altKey])).toEqual([
      ["t", "KeyT", true, false, false],
      ["F5", "F5", false, false, false],
      ["\\", "Backslash", true, true, false],
    ]);
  });

  it("sends an event that a handler can cancel", () => {
    const stop = vi.fn((e: KeyboardEvent) => e.preventDefault());
    window.addEventListener("keydown", stop);
    pressKeys({ key: "a", ctrl: true });
    window.removeEventListener("keydown", stop);
    expect(stop).toHaveBeenCalledOnce();
    expect(stop.mock.calls[0][0].defaultPrevented).toBe(true);
  });
});
