// What a file pane does to files and apps: open, new, rename, delete, copy, paste, ZIP, sync.
// Split out of ExplorerPane.tsx (step 5); the pane passes in what these actions need.
import type { Column, Entry, ViewMode } from "../lib/types";
import type { Shared } from "../lib/shared";
import { api, errorText } from "../lib/api";
import { isApps, parentOf } from "../lib/paths";
import { AppIcon, loadApps } from "./apps";
import { confirmDialog } from "../ui/ConfirmDialog";
import { opensInTab } from "../editor/editorText";

export interface FileActionsDeps {
  shared: Shared;
  view: ViewMode;
  /** The folder on screen. */
  current: string;
  columns: Column[];
  activeCol: number;
  setRenaming: (path: string | null) => void;
  /** Read the open folders again. Never fails. */
  reload: () => Promise<void>;
  /** After a change: reload here (selecting something) and in the other panes. */
  changed: (focus?: { dir: string; select: string | null }) => Promise<void>;
  enterFolder: (col: number, entry: Entry) => Promise<void>;
}

export function fileActions(d: FileActionsDeps) {
  const { shared, view, current, columns, activeCol, setRenaming, reload, changed, enterFolder } = d;
  const toast = shared.toast;
  const fail = (e: unknown) => toast(errorText(e));

  /** Uninstall an app, after a popup that says exactly what will happen. */
  const uninstall = async (entry: Entry) => {
    const id = entry.appId;
    if (!id) return;
    try {
      const plan = await api.uninstallPlan(id, entry.name);
      const message =
        plan.kind === "store"
          ? `${entry.name} and its data will be removed from this PC.`
          : plan.kind === "program"
            ? `This starts the uninstaller for "${plan.target}". It may ask you to confirm again or for admin permission.`
            : `Windows doesn't list an uninstaller for ${entry.name}. Its "Installed apps" page will open so you can remove it there.`;
      const ok = await confirmDialog({
        title: `Uninstall ${entry.name}?`,
        message,
        confirmLabel: plan.kind === "settings" ? "Open Installed apps" : "Uninstall",
        danger: plan.kind !== "settings",
        icon: <AppIcon id={id} size={32} fetch={48} />,
      });
      if (!ok) return;
      const result = await api.uninstallApp(id, entry.name);
      if (result === "removed") {
        toast(`${entry.name} was uninstalled.`);
        await loadApps(true);
        void reload();
      } else if (result === "started") {
        toast(`The ${plan.target} uninstaller is open. Press F5 here when it's done.`);
      }
    } catch (e) {
      fail(e);
    }
  };

  const openEntry = (col: number, entry: Entry) => {
    if (entry.appId) {
      api.launchApp(entry.appId).then(() => toast(`Opening ${entry.name}…`), fail);
      return;
    }
    if (entry.isDir) void enterFolder(col, entry);
    else if (shared.openTextInTab && opensInTab(entry)) shared.openEditor(entry.path);
    else api.open(entry.path).catch(fail);
  };

  /** The folder that paste / new folder act on. */
  const targetFolder = () => (view === "details" ? current : (columns[activeCol]?.path ?? current));

  const newFolder = async (dir = targetFolder()) => {
    if (!dir || isApps(dir)) return;
    try {
      const created = await api.createFolder(dir);
      await changed({ dir, select: created });
      setRenaming(created);
    } catch (e) {
      fail(e);
    }
  };

  const newTextFile = async (dir = targetFolder()) => {
    if (isApps(dir)) return;
    try {
      const created = await api.createFile(dir);
      await changed({ dir, select: created });
      setRenaming(created);
    } catch (e) {
      fail(e);
    }
  };

  const renameCommit = async (path: string, newName: string) => {
    setRenaming(null);
    try {
      const to = await api.renamePath(path, newName);
      await changed({ dir: parentOf(to) ?? to, select: to });
    } catch (e) {
      fail(e);
    }
  };

  const trash = async (items: Entry[]) => {
    items = items.filter((x) => !x.appId);
    if (!items.length) return;
    const one = items.length === 1;
    const what = one ? `"${items[0].name}" goes` : `These ${items.length} items go`;
    // Not "danger", and focus starts on the confirm button: the Recycle Bin can undo this (#34).
    const ok = await confirmDialog({
      title: "Move to Recycle Bin?",
      message: `${what} to the Recycle Bin. You can restore ${one ? "it" : "them"} from there.`,
      confirmLabel: "Move to Recycle Bin",
      focusConfirm: true,
    });
    if (!ok) return;
    try {
      await api.deleteToTrash(items.map((e) => e.path));
      await changed();
    } catch (e) {
      fail(e);
    }
  };

  /** Shift+Delete: for good, without the Recycle Bin (#47). */
  const deletePermanently = async (items: Entry[]) => {
    items = items.filter((x) => !x.appId);
    if (!items.length) return;
    const what = items.length === 1 ? `"${items[0].name}"` : `these ${items.length} items`;
    // Danger, and focus starts on Cancel: this cannot be undone, so Enter alone never deletes.
    const ok = await confirmDialog({
      title: "Delete permanently?",
      message: `Permanently delete ${what}? You can't undo this.`,
      confirmLabel: "Delete permanently",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deletePermanently(items.map((e) => e.path));
    } catch (e) {
      fail(e);
    }
    // Also after a failure: the other items are gone.
    await changed().catch(fail);
  };

  const copyPath = (paths: string | string[]) => {
    const list = Array.isArray(paths) ? paths : [paths];
    navigator.clipboard
      .writeText(list.map((p) => `"${p}"`).join("\r\n"))
      .then(() => toast(list.length === 1 ? "Path copied." : `${list.length} paths copied.`), fail);
  };

  const setClip = (items: Entry[], cut: boolean) => {
    items = items.filter((x) => !x.appId);
    if (!items.length) return;
    shared.setClipboard({ paths: items.map((e) => e.path), cut });
    const what = items.length === 1 ? `"${items[0].name}"` : `${items.length} items`;
    toast(`${cut ? "Cut" : "Copied"} ${what}. Paste with Ctrl+V.`);
  };

  const paste = async (dir = targetFolder()) => {
    const clip = shared.clipboard;
    if (!clip || !dir || isApps(dir)) return;
    try {
      const made = await api.pasteItems(clip.paths, dir, clip.cut);
      if (clip.cut) shared.setClipboard(null);
      await changed({ dir, select: made[made.length - 1] ?? null });
    } catch (e) {
      fail(e);
    }
  };

  const compress = async (items: Entry[]) => {
    toast("Compressing…");
    try {
      const zip = await api.compressToZip(items.map((e) => e.path));
      await changed({ dir: parentOf(zip) ?? zip, select: zip });
      toast("ZIP file created.");
    } catch (e) {
      fail(e);
    }
  };

  const keepOnDevice = async (entry: Entry, keep: boolean) => {
    try {
      await api.setKeepOnDevice(entry.path, keep);
      toast(keep ? "Downloading and keeping it on this device." : "Freeing up space. It stays available online.");
      await changed();
    } catch (e) {
      fail(e);
    }
  };

  const properties = (path: string) => api.showProperties(path).catch(fail);

  /** Read the installed apps again and show them. reload uses the same new list, and shows a failure in the column. */
  const refreshApps = () => {
    loadApps(true).catch(() => {});
    void reload();
  };

  return {
    uninstall,
    openEntry,
    targetFolder,
    newFolder,
    newTextFile,
    renameCommit,
    trash,
    deletePermanently,
    copyPath,
    setClip,
    paste,
    compress,
    keepOnDevice,
    properties,
    refreshApps,
  };
}

export type FileActions = ReturnType<typeof fileActions>;
