// A stand-in for src/editor/cmEditor.ts in screen tests: CodeMirror does not run in jsdom, so a text
// box takes its place. Use it with vi.mock("./cmEditor", () => import("../test/fakeCodeMirror")).
import type { CodeEditor, EditorOptions } from "../editor/cmEditor";

export function createEditor(o: EditorOptions): CodeEditor {
  const box = document.createElement("textarea");
  box.value = o.text;
  box.readOnly = o.readOnly;
  box.setAttribute("aria-label", o.label);
  o.parent.append(box);
  let saved = o.text;
  box.addEventListener("input", () => o.onDirty(box.value !== saved));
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
