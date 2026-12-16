// The sort order of each folder, remembered between runs and shared by every pane.
// A folder that was never sorted uses the default order.

import { useSyncExternalStore } from "react";
import type { Sort } from "./components/DetailsView";
import { pathKey } from "./paths";

const KEY = "folderSorts";
/** Folders remembered at most; the ones sorted longest ago are forgotten first. */
const MAX = 1000;

function read<T>(key: string): T | null {
  try {
    const v = localStorage.getItem(key);
    return v == null ? null : (JSON.parse(v) as T);
  } catch {
    return null;
  }
}

/** Before per-folder sorting there was one order for everything ("sort"): it stays the default. */
export const DEFAULT_SORT: Sort = read<Sort>("sort") ?? { key: "name", asc: true, foldersFirst: true };

let sorts: Record<string, Sort> = read<Record<string, Sort>>(KEY) ?? {};
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function sortOf(all: Record<string, Sort>, folder: string): Sort {
  return (folder && all[pathKey(folder)]) || DEFAULT_SORT;
}

/** Change one folder's order and remember it. */
export function setFolderSort(folder: string, change: (s: Sort) => Sort) {
  if (!folder) return;
  const k = pathKey(folder);
  const next = { ...sorts };
  const value = change(next[k] ?? DEFAULT_SORT);
  // Delete first so the folder moves to the end: the newest are kept when the list is full.
  delete next[k];
  next[k] = value;
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) delete next[old];
  sorts = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(sorts));
  } catch {
    // Storage full or blocked: the order still applies until the app closes.
  }
  listeners.forEach((fn) => fn());
}

/** Every remembered folder order; re-renders when any of them changes. */
export function useFolderSorts(): Record<string, Sort> {
  return useSyncExternalStore(subscribe, () => sorts);
}
