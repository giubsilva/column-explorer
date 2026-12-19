# 0010. The file list holds focus, not its rows

Status: accepted
Date: 2026-12-19
Issue: #68

## Context
The file lists have roles (#34), but no element in them took focus. Keys are handled for the whole
window (`paneKeys.ts`). A screen reader did not say the row that ↑ or ↓ selected.
Long folders draw only the rows in view (`windowed.ts`).

## Options
- A. The active list takes focus. `aria-activedescendant` on the list names the current row.
- B. Roving focus: each row takes focus in turn (`tabIndex` on the current row).

## Decision
- Option A, the owner's choice.
- With B, a row that scrolls out of a long folder is removed, and focus falls to the page.
- With A, the window key handler stays as it is. Keys on the list reach it.
- Some older screen readers support `aria-activedescendant` less well than moving focus. Narrator, NVDA
  and JAWS on Chromium (WebView2) support it.

## Rules
- The list names a row only while that row is drawn. A long list draws it one frame after it scrolls.
- The list takes focus only from nothing, another file list or a button in its pane. Never from a text box,
  the sidebar, a terminal, a menu or a dialog.
- A panel that gives the keyboard back to the files calls `focusActiveList` (`lib/focus.ts`), not `blur()`.
- Row ids use the row number, not the file path.
- The photo grid ("See all") never takes focus. It is a plain list; the shown photo has `aria-current`.

## Effects
- Only the active list is in the Tab order.
- The list shows no focus ring. The active column and the selected row show where the keyboard is.
