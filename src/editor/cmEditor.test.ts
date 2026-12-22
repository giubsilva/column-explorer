// The real CodeMirror set-up (#106): Tab, Ctrl+M, comments and AltGr keys. The screen tests use a stand-in instead.
import { defaultKeymap } from "@codemirror/commands";
import { foldKeymap } from "@codemirror/language";
import { describe, expect, it, vi } from "vitest";
import { createEditor, withoutAltGrKeys } from "./cmEditor";
import type { EditorLanguage } from "./editorLanguages";

function open(doc: string, language: EditorLanguage = "text", readOnly = false) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const onTabMovesFocus = vi.fn();
  const ed = createEditor({
    parent,
    text: doc,
    language,
    readOnly,
    label: "Text of Sam.ts",
    onDirty: () => {},
    onCursor: () => {},
    onTabMovesFocus,
  });
  const content = parent.querySelector<HTMLElement>(".cm-content")!;
  /** Sends a key to the text. Returns true if the editor used it. */
  const press = (key: string, keyCode: number, mods: { ctrlKey?: boolean; altKey?: boolean } = {}) => {
    const e = new KeyboardEvent("keydown", { key, keyCode, bubbles: true, cancelable: true, ...mods });
    content.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const text = () => ed.snapshot().text;
  return { ed, press, text, onTabMovesFocus };
}

describe("editor keys", () => {
  it("indents with Tab, in the file's own indent", () => {
    const four = open("a\nb");
    expect(four.press("Tab", 9)).toBe(true);
    expect(four.text()).toBe("    a\nb");
    const two = open("if (x) {\n  y();\n}");
    two.press("Tab", 9);
    expect(two.text()).toBe("  if (x) {\n  y();\n}");
    const tabs = open("{\n\tx\n}");
    tabs.press("Tab", 9);
    expect(tabs.text()).toBe("\t{\n\tx\n}");
  });

  it("lets Tab move the focus after Ctrl+M, and tells the status line", () => {
    const { press, text, onTabMovesFocus } = open("a");
    expect(press("m", 77, { ctrlKey: true })).toBe(true);
    expect(onTabMovesFocus).toHaveBeenLastCalledWith(true);
    expect(press("Tab", 9)).toBe(false);
    expect(text()).toBe("a");
    press("m", 77, { ctrlKey: true });
    expect(onTabMovesFocus).toHaveBeenLastCalledWith(false);
    expect(press("Tab", 9)).toBe(true);
  });

  it("never takes Tab in read-only text", () => {
    const { press, text } = open("a", "text", true);
    expect(press("Tab", 9)).toBe(false);
    expect(text()).toBe("a");
  });

  it("comments and uncomments lines with Ctrl+/ once the language has loaded", async () => {
    const ts = open("let a = 1;", "typescript");
    await vi.waitFor(() => {
      ts.press("/", 191, { ctrlKey: true });
      expect(ts.text()).toBe("// let a = 1;");
    });
    ts.press("/", 191, { ctrlKey: true });
    expect(ts.text()).toBe("let a = 1;");
    const ini = open("name=Sam", "ini");
    await vi.waitFor(() => {
      ini.press("/", 191, { ctrlKey: true });
      expect(ini.text()).toBe("; name=Sam");
    });
  });

  it("leaves characters typed with AltGr (Ctrl+Alt) to the keyboard", async () => {
    const { press } = open("a {\n  b\n}", "typescript");
    await new Promise((r) => setTimeout(r, 50));
    for (const [key, code] of [
      ["[", 56],
      ["]", 57],
      ["\\", 219],
      ["g", 71],
    ] as const) {
      expect(press(key, code, { ctrlKey: true, altKey: true }), key).toBe(false);
    }
  });
});

describe("withoutAltGrKeys", () => {
  it("drops Ctrl+Alt+character keys and keeps the others", () => {
    const keys = withoutAltGrKeys([...defaultKeymap, ...foldKeymap]).map((b) => b.key);
    expect(keys).not.toContain("Ctrl-Alt-[");
    expect(keys).not.toContain("Mod-Alt-\\");
    expect(keys).toContain("Mod-Alt-ArrowUp");
    expect(keys).toContain("Ctrl-Shift-[");
    expect(keys).toContain("Mod-/");
    expect(withoutAltGrKeys([{ key: "Ctrl-Alt--" }, { key: "Alt-l" }]).map((b) => b.key)).toEqual(["Alt-l"]);
  });
});
