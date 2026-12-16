import { api } from "./api";

/** Start-up times measured on this PC (the last few of each), for Settings. */
export interface PerfStats {
  /** Launch → first folder drawn, in ms. */
  cold: number[];
  /** Hidden window asked to show → drawn again, in ms. */
  warm: number[];
}

const KEY = "perfStats";
const KEEP = 5;

export function perfStats(): PerfStats {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return { cold: Array.isArray(s?.cold) ? s.cold : [], warm: Array.isArray(s?.warm) ? s.warm : [] };
  } catch {
    return { cold: [], warm: [] };
  }
}

function add(kind: keyof PerfStats, ms: number) {
  const s = perfStats();
  s[kind] = [...s[kind], Math.round(ms)].slice(-KEEP);
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new Event("perf-stats"));
}

export const average = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** After two frames: the browser has painted what React just rendered. */
const afterPaint = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

let firstDone = false;
/** The first folder is on screen: record how long the start took (once per window). */
export function markFirstFolder() {
  if (firstDone) return;
  firstDone = true;
  afterPaint(() => {
    api
      .startupDone()
      .then((ms) => ms != null && add("cold", ms))
      .catch(() => {});
  });
}

/** The hidden window was shown again: record how long that took. */
export function markShown() {
  afterPaint(() => {
    api
      .shownDone()
      .then((ms) => ms != null && add("warm", ms))
      .catch(() => {});
  });
}
