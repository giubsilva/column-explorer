// Where the keyboard goes when a panel hands it back to the files (#68).

/** Marks an element as a file list that can hold the keyboard (explorer/listFocus.ts). */
export const LIST_ATTR = "data-file-list";

/**
 * Give the keyboard to the active file list of the focused pane in `scope`.
 * False if there is none (for example, the focused pane is a terminal).
 */
export function focusActiveList(scope: ParentNode = document): boolean {
  const el = scope.querySelector<HTMLElement>(`.explorer-pane.focused [${LIST_ATTR}][tabindex="0"]`);
  el?.focus({ preventScroll: true });
  return !!el;
}
