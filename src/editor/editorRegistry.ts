// The open editor tabs, for the rest of the app: which have unsaved changes (the dot on the tab),
// Ctrl+S, and the question before a tab with unsaved changes closes.
import { useSyncExternalStore } from "react";
import { choiceDialog } from "../ui/ConfirmDialog";

export interface EditorHandle {
  /** The file name, for the save question. */
  name: string;
  isDirty: () => boolean;
  /** Saves; resolves false when the save did not happen (the user cancelled, or an error). */
  save: () => Promise<boolean>;
}

const handles = new Map<string, EditorHandle>();
let dirty: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

/** An editor pane calls this when it opens. The returned function removes it. */
export function registerEditor(paneId: string, handle: EditorHandle): () => void {
  handles.set(paneId, handle);
  return () => {
    if (handles.get(paneId) === handle) handles.delete(paneId);
    setDirty(paneId, false);
  };
}

export function setDirty(paneId: string, on: boolean) {
  if (dirty.has(paneId) === on) return;
  const next = new Set(dirty);
  if (on) next.add(paneId);
  else next.delete(paneId);
  dirty = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The editor tabs with unsaved changes. */
export const useDirtyTabs = () => useSyncExternalStore(subscribe, () => dirty);

/** Ctrl+S: save the editor in this pane. False when there is no editor there. */
export function saveEditor(paneId: string): boolean {
  const h = handles.get(paneId);
  if (!h) return false;
  void h.save();
  return true;
}

/**
 * Before a tab closes: ask about unsaved changes. Resolves true when the tab may close
 * (no changes, saved, or the user chose Don't save), false to keep it open.
 */
export async function confirmCloseEditor(paneId: string): Promise<boolean> {
  const h = handles.get(paneId);
  if (!h?.isDirty()) return true;
  const choice = await choiceDialog({
    title: `Save changes to ${h.name}?`,
    message: "If you don't save, your changes are lost.",
    confirmLabel: "Save",
    altLabel: "Don't save",
    // Saving loses nothing, so Enter saves.
    focusConfirm: true,
  });
  if (choice === "cancel") return false;
  if (choice === "alt") return true;
  return h.save();
}

/**
 * Before the window closes, the app quits or an update restarts it: ask about each editor tab
 * with unsaved changes, one by one. Resolves false as soon as the user chooses Cancel.
 */
export async function confirmCloseAllEditors(): Promise<boolean> {
  for (const id of [...dirty]) {
    if (!(await confirmCloseEditor(id))) return false;
  }
  return true;
}
