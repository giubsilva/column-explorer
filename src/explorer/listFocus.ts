// Screen readers follow the keyboard in the file lists (#68). Keys are handled for the whole
// window (paneKeys.ts), so rows never take focus: the active list holds it and points
// aria-activedescendant at the current row. Reasons: docs/decisions/0010-list-focus.md

import { useEffect, useId, type RefObject } from "react";
import { LIST_ATTR } from "../lib/focus";
import type { Windowed } from "./windowed";

/**
 * True when a file list may take focus from what holds it now: nothing, another file list,
 * or a button in the same pane. Never a text box, the sidebar, a terminal, a menu or a dialog.
 */
export function focusIsFree(list: HTMLElement): boolean {
  const a = document.activeElement as HTMLElement | null;
  if (!a || a === document.body || a.hasAttribute(LIST_ATTR)) return true;
  if (a.closest(".context-menu, .modal, .tutorial-card")) return false;
  return a.tagName === "BUTTON" && a.closest(".explorer-pane") === list.closest(".explorer-pane");
}

/**
 * Focus and aria-activedescendant for one file list.
 * @param takes the list is the one the keys act on (its pane and, in columns, its column are active)
 * @param cursor index of the current row, or -1
 * @param busy a name is being edited (the name box holds focus, and its row is not an option)
 */
export function useListFocus(
  box: RefObject<HTMLElement | null>,
  takes: boolean,
  cursor: number,
  win: Windowed,
  busy: boolean,
) {
  const base = useId();
  const rowId = (index: number) => `${base}row${index}`;
  // A long list draws its rows one frame after it scrolls: name the row only once it is drawn.
  const drawn = cursor >= win.start && cursor < win.end;

  useEffect(() => {
    const el = box.current;
    if (takes && !busy && el && focusIsFree(el)) el.focus({ preventScroll: true });
  }, [box, takes, busy, cursor]);

  return {
    rowId,
    listProps: {
      [LIST_ATTR]: "",
      tabIndex: takes ? 0 : -1,
      "aria-activedescendant": drawn && !busy ? rowId(cursor) : undefined,
    },
  };
}
