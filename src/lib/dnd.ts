// Drag and drop of files between columns, the details list, the folder tree and split panes.
// The dragged paths are kept here because browsers hide drag data until the drop.

import { isApps, samePath } from "./paths";

let dragging: string[] | null = null;
let onDrop: ((paths: string[], dest: string, copy: boolean) => void) | null = null;

/** The app registers what a drop does (copy or move, then refresh). */
export function setDropHandler(fn: (paths: string[], dest: string, copy: boolean) => void) {
  onDrop = fn;
}

export function startDrag(e: React.DragEvent, paths: string[]) {
  dragging = paths;
  e.dataTransfer.effectAllowed = "copyMove";
  e.dataTransfer.setData("text/plain", paths.join("\n"));
  const label = document.createElement("div");
  label.className = "drag-ghost";
  label.textContent = paths.length === 1 ? (paths[0].split(/[\\/]/).pop() ?? "") : `${paths.length} items`;
  document.body.appendChild(label);
  e.dataTransfer.setDragImage(label, -12, -8);
  setTimeout(() => label.remove(), 0);
}

export function endDrag() {
  dragging = null;
  document.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
}

function isInside(child: string, parent: string) {
  const c = child.toLowerCase();
  const p = parent.toLowerCase().replace(/[\\/]+$/, "");
  return c === p || c.startsWith(p + "\\") || c.startsWith(p + "/");
}

/** A folder can take the drop unless it is one of the dragged items or inside one. */
export function canDropInto(dest: string) {
  return !!dragging && !dragging.some((p) => samePath(p, dest) || isInside(dest, p));
}

/** Props that make an element a drop target for the folder `dest`. */
export function dropTarget(dest: string | null | undefined) {
  if (!dest || isApps(dest)) return {};
  return {
    onDragOver: (e: React.DragEvent) => {
      if (!canDropInto(dest)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = e.ctrlKey ? "copy" : "move";
      (e.currentTarget as HTMLElement).classList.add("drop-target");
    },
    onDragLeave: (e: React.DragEvent) => {
      (e.currentTarget as HTMLElement).classList.remove("drop-target");
    },
    onDrop: (e: React.DragEvent) => {
      if (!canDropInto(dest)) return;
      e.preventDefault();
      e.stopPropagation();
      const paths = dragging!;
      endDrag();
      onDrop?.(paths, dest, e.ctrlKey);
    },
  };
}
