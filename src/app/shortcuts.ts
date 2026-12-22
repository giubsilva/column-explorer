/**
 * Every keyboard shortcut, for the shortcuts panel (Ctrl+K / F1 / ?).
 * An entry with `run` can be started from the panel with Enter: the panel replays
 * that key press, so the panel and the real shortcut always do the same thing.
 */

export interface KeyPress {
  key: string;
  code?: string;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

export interface Shortcut {
  group: string;
  label: string;
  /** Key combos as shown, e.g. ["Ctrl", "T"]; several combos mean "or". */
  keys: string[][];
  run?: KeyPress;
}

const k = (...combos: string[]) => combos.map((c) => c.split(" "));

export const SHORTCUTS: Shortcut[] = [
  // Getting around
  { group: "Move around", label: "Move up and down the list", keys: k("↑", "↓") },
  { group: "Move around", label: "Open the folder / go into the next column", keys: k("→") },
  { group: "Move around", label: "Back to the previous column", keys: k("←") },
  { group: "Move around", label: "First / last item", keys: k("Home", "End") },
  { group: "Move around", label: "Jump a page up / down", keys: k("PgUp", "PgDn") },
  { group: "Move around", label: "Open the selected file or folder", keys: k("Enter") },
  { group: "Move around", label: "Open folder in a new tab", keys: k("Ctrl Enter") },
  { group: "Move around", label: "Open folder in the split below", keys: k("Shift Enter") },
  { group: "Move around", label: "Go back", keys: k("Alt ←"), run: { key: "ArrowLeft", alt: true } },
  { group: "Move around", label: "Go forward", keys: k("Alt →"), run: { key: "ArrowRight", alt: true } },
  {
    group: "Move around",
    label: "Go to the parent folder",
    keys: k("Alt ↑", "Backspace"),
    run: { key: "ArrowUp", alt: true },
  },
  { group: "Move around", label: "Type a path in the address bar", keys: k("Ctrl L"), run: { key: "l", ctrl: true } },
  {
    group: "Move around",
    label: "Show all installed apps",
    keys: k("Ctrl Shift A"),
    run: { key: "A", ctrl: true, shift: true },
  },
  { group: "Move around", label: "Refresh", keys: k("F5"), run: { key: "F5" } },

  // Focus
  { group: "Focus", label: "Next area (sidebar → files → split)", keys: k("F6"), run: { key: "F6" } },
  { group: "Focus", label: "Previous area", keys: k("Shift F6"), run: { key: "F6", shift: true } },
  { group: "Focus", label: "Go to the sidebar", keys: k("Ctrl Shift E"), run: { key: "E", ctrl: true, shift: true } },
  { group: "Focus", label: "Sidebar: open or close a folder", keys: k("→", "←") },
  { group: "Focus", label: "Sidebar: show it and go back to the files", keys: k("Enter") },
  { group: "Focus", label: "Back to the files", keys: k("Esc") },

  // Search
  { group: "Search", label: "Filter this folder: just start typing", keys: k("a … z") },
  { group: "Search", label: "Pick a result", keys: k("↑", "↓") },
  { group: "Search", label: "Open the result / step into the folder", keys: k("Enter", "→") },
  { group: "Search", label: "Delete a letter", keys: k("Backspace") },
  { group: "Search", label: "Clear the search", keys: k("Esc") },
  { group: "Search", label: "Edit the search in the search box", keys: k("Ctrl F"), run: { key: "f", ctrl: true } },
  {
    group: "Search",
    label: "Search files and folders (subfolders, drives)",
    keys: k("Ctrl Shift F"),
    run: { key: "F", ctrl: true, shift: true },
  },
  { group: "Search", label: "Search panel: this folder / drive / everywhere", keys: k("Alt 1", "Alt 2", "Alt 3") },
  { group: "Search", label: "Search panel: also search inside text files", keys: k("Alt C") },
  { group: "Search", label: "Search panel: show all / folders only / files only", keys: k("Alt T") },
  { group: "Search", label: "Search panel: show the result in its folder", keys: k("Ctrl Enter") },

  // Files
  {
    group: "Files",
    label: "Right-click menu for the selection",
    keys: k("Shift F10", "Menu"),
    run: { key: "F10", shift: true },
  },
  { group: "Files", label: "Select more items", keys: k("Shift ↑", "Shift ↓") },
  { group: "Files", label: "Select all", keys: k("Ctrl A"), run: { key: "a", ctrl: true } },
  { group: "Files", label: "Copy", keys: k("Ctrl C"), run: { key: "c", ctrl: true } },
  { group: "Files", label: "Cut", keys: k("Ctrl X"), run: { key: "x", ctrl: true } },
  { group: "Files", label: "Paste", keys: k("Ctrl V"), run: { key: "v", ctrl: true } },
  { group: "Files", label: "Rename", keys: k("F2"), run: { key: "F2" } },
  { group: "Files", label: "Delete (to the Recycle Bin)", keys: k("Delete"), run: { key: "Delete" } },
  {
    group: "Files",
    label: "Delete permanently (asks first)",
    keys: k("Shift Delete"),
    run: { key: "Delete", shift: true },
  },
  { group: "Files", label: "New folder", keys: k("Ctrl Shift N"), run: { key: "N", ctrl: true, shift: true } },
  { group: "Files", label: "Copy as path", keys: k("Ctrl Shift C"), run: { key: "C", ctrl: true, shift: true } },
  { group: "Files", label: "Properties", keys: k("Alt Enter"), run: { key: "Enter", alt: true } },
  { group: "Files", label: "Clear the selection", keys: k("Esc") },
  { group: "Files", label: "Edit a text file in a tab", keys: k("Right-click → Edit in tab") },

  // Editor tab
  { group: "Editor tab", label: "Save", keys: k("Ctrl S") },
  { group: "Editor tab", label: "Find in the text", keys: k("Ctrl F") },
  { group: "Editor tab", label: "Undo / redo", keys: k("Ctrl Z", "Ctrl Y") },
  { group: "Editor tab", label: "Indent / outdent the lines", keys: k("Tab", "Shift Tab") },
  { group: "Editor tab", label: "Tab moves the focus out of the text (on / off)", keys: k("Ctrl M") },
  { group: "Editor tab", label: "Leave the text once: press Esc, then Tab", keys: k("Esc") },
  { group: "Editor tab", label: "Comment / uncomment the lines", keys: k("Ctrl /") },
  { group: "Editor tab", label: "Fold / unfold the code block", keys: k("Ctrl Shift [", "Ctrl Shift ]") },

  // Tabs and split
  { group: "Tabs and split", label: "New tab", keys: k("Ctrl T"), run: { key: "t", ctrl: true } },
  { group: "Tabs and split", label: "Close tab", keys: k("Ctrl W"), run: { key: "w", ctrl: true } },
  {
    group: "Tabs and split",
    label: "Rename tab (double-click the tab also works)",
    keys: k("Shift F2"),
    run: { key: "F2", shift: true },
  },
  { group: "Tabs and split", label: "Pin tab, tab colour, reset name", keys: k("Right-click the tab") },
  {
    group: "Tabs and split",
    label: "Next / previous tab",
    keys: k("Ctrl Tab", "Ctrl Shift Tab"),
    run: { key: "Tab", ctrl: true },
  },
  { group: "Tabs and split", label: "Go to tab 1 … 9", keys: k("Ctrl 1 … 9") },
  {
    group: "Tabs and split",
    label: "Split screen with this folder",
    keys: k("Ctrl \\"),
    run: { key: "\\", code: "Backslash", ctrl: true },
  },
  {
    group: "Tabs and split",
    label: "Terminal in the split below",
    keys: k("Ctrl `"),
    run: { key: "`", code: "Backquote", ctrl: true },
  },
  {
    group: "Tabs and split",
    label: "Terminal in a new tab",
    keys: k("Ctrl Shift `"),
    run: { key: "~", code: "Backquote", ctrl: true, shift: true },
  },
  { group: "Tabs and split", label: "Terminal menu", keys: k("Alt T"), run: { key: "t", alt: true } },

  // View
  { group: "View", label: "View menu", keys: k("Alt V"), run: { key: "v", alt: true } },
  { group: "View", label: "Sort menu (name, date, type, size)", keys: k("Alt S"), run: { key: "s", alt: true } },
  {
    group: "View",
    label: "Columns view",
    keys: k("Ctrl Shift 1"),
    run: { key: "!", code: "Digit1", ctrl: true, shift: true },
  },
  {
    group: "View",
    label: "Details view",
    keys: k("Ctrl Shift 2"),
    run: { key: "@", code: "Digit2", ctrl: true, shift: true },
  },
  { group: "View", label: "Show / hide preview", keys: k("Ctrl Shift P"), run: { key: "P", ctrl: true, shift: true } },
  { group: "View", label: "See all photos as thumbnails", keys: k("Ctrl G"), run: { key: "g", ctrl: true } },
  {
    group: "View",
    label: "Bigger thumbnails",
    keys: k("Ctrl ]", "Ctrl Wheel ↑"),
    run: { key: "]", code: "BracketRight", ctrl: true },
  },
  {
    group: "View",
    label: "Smaller thumbnails",
    keys: k("Ctrl [", "Ctrl Wheel ↓"),
    run: { key: "[", code: "BracketLeft", ctrl: true },
  },
  { group: "View", label: "Show / hide hidden files", keys: k("Ctrl H"), run: { key: "h", ctrl: true } },
  { group: "View", label: "Bigger text", keys: k("Ctrl +"), run: { key: "=", code: "Equal", ctrl: true } },
  { group: "View", label: "Smaller text", keys: k("Ctrl −"), run: { key: "-", code: "Minus", ctrl: true } },
  {
    group: "View",
    label: "Bigger icons",
    keys: k("Ctrl Shift +", "Ctrl Wheel ↑"),
    run: { key: "+", code: "Equal", ctrl: true, shift: true },
  },
  {
    group: "View",
    label: "Smaller icons",
    keys: k("Ctrl Shift −", "Ctrl Wheel ↓"),
    run: { key: "_", code: "Minus", ctrl: true, shift: true },
  },
  {
    group: "View",
    label: "Normal text and icon size",
    keys: k("Ctrl 0"),
    run: { key: "0", code: "Digit0", ctrl: true },
  },
  { group: "View", label: "Light / dark theme", keys: k("Ctrl Shift L"), run: { key: "L", ctrl: true, shift: true } },

  // Help
  { group: "Help", label: "Keyboard shortcuts (this list)", keys: k("Ctrl K", "F1", "?") },
  { group: "Help", label: "Start the tutorial", keys: k("Ctrl Shift H"), run: { key: "H", ctrl: true, shift: true } },
  { group: "Help", label: "Tutorial: next / previous step", keys: k("Alt N", "Alt P") },
  { group: "Help", label: "Menus: move, open a submenu, go back", keys: k("↑ ↓", "→", "← / Esc") },
];

/** Replay a shortcut as if it had been pressed. */
export function pressKeys(p: KeyPress) {
  window.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: p.key,
      code: p.code ?? (p.key.length === 1 ? `Key${p.key.toUpperCase()}` : p.key),
      ctrlKey: !!p.ctrl,
      shiftKey: !!p.shift,
      altKey: !!p.alt,
      bubbles: true,
      cancelable: true,
    }),
  );
}
