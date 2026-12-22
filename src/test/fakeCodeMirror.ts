// A stand-in for src/editor/cmEditor.ts in screen tests: jsdom has no layout, so a text box takes the
// place of CodeMirror. Use it with vi.mock("./cmEditor", () => import("../test/fakeCodeMirror")).
// The real set-up has its own tests: src/editor/cmEditor.test.ts.
import type { CodeEditor, EditorOptions } from "../editor/cmEditor";

export function createEditor(o: EditorOptions): CodeEditor {
  const box = document.createElement("textarea");
  box.value = o.text;
  box.readOnly = o.readOnly;
  box.setAttribute("aria-label", o.label);
  o.parent.append(box);
  let saved = o.text;
  box.addEventListener("input", () => o.onDirty(box.value !== saved));
  // Ctrl+M as in cmEditor.ts: switches what Tab does and tells the status line.
  let tabMoves = false;
  box.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === "m") {
      tabMoves = !tabMoves;
      o.onTabMovesFocus(tabMoves);
    }
  });
  return {
    snapshot: () => {
      const text = box.value;
      return {
        text,
        saved: () => {
          saved = text;
          o.onDirty(box.value !== saved);
        },
      };
    },
    focus: () => box.focus(),
    find: () => {},
    destroy: () => box.remove(),
  };
}
