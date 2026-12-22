import { describe, expect, it } from "vitest";
import { detectIndent, LANGUAGE_BY_EXT, LANGUAGE_LABELS, languageOf } from "./editorLanguages";
import { typeOf } from "../search/fileTypes";
import { canEdit } from "./editorText";

const file = (ext: string) => ({ isDir: false, extension: ext, appId: undefined });

describe("editor languages", () => {
  it("picks colours for Markdown and JSON, from the extension in any case", () => {
    expect(languageOf("C:\\Users\\Sam\\README.MD")).toBe("markdown");
    expect(languageOf("C:\\Users\\Sam\\notes.markdown")).toBe("markdown");
    expect(languageOf("C:\\Users\\Sam\\a.b\\settings.json")).toBe("json");
    expect(languageOf("C:\\Users\\Sam\\app.log")).toBe("text");
    expect(languageOf("C:\\Users\\Sam\\.gitignore")).toBe("text");
  });

  it("picks the language of a code file", () => {
    const cases: [string, string][] = [
      ["app.TSX", "tsx"],
      ["index.ts", "typescript"],
      ["vite.config.mjs", "javascript"],
      ["main.py", "python"],
      ["lib.rs", "rust"],
      ["main.c", "c"],
      ["main.cpp", "cpp"],
      ["Program.cs", "csharp"],
      ["App.java", "java"],
      ["main.go", "go"],
      ["page.htm", "html"],
      ["site.css", "css"],
      ["data.xml", "xml"],
      ["ci.yml", "yaml"],
      ["Cargo.toml", "toml"],
      ["desktop.ini", "ini"],
      ["setup.psm1", "powershell"],
      ["query.sql", "sql"],
    ];
    for (const [name, language] of cases) expect(languageOf(`C:\\Users\\Sam\\${name}`)).toBe(language);
    for (const name of ["run.bat", "table.csv", "notes.txt", "constructor", "a.constructor", "a.toString"]) {
      expect(languageOf(`C:\\Users\\Sam\\${name}`)).toBe("text");
    }
  });

  it("offers Edit in tab for every file type that has a language, and search lists it under Text & code", () => {
    for (const ext of LANGUAGE_BY_EXT.keys()) {
      expect(canEdit(file(ext)), ext).toBe(true);
      expect(typeOf(`Sam.${ext}`, false).label, ext).toBe("Text & code");
    }
  });

  it("has a label for every language", () => {
    for (const language of LANGUAGE_BY_EXT.values()) expect(LANGUAGE_LABELS[language]).toBeTruthy();
  });
});

describe("detectIndent", () => {
  it("finds the indent the file uses", () => {
    expect(detectIndent("a\n  b\n    c\n  d")).toBe("  ");
    expect(detectIndent("def f():\n    x = 1\n    if x:\n        y()")).toBe("    ");
    expect(detectIndent("{\n\tx\n\t\ty\n}")).toBe("\t");
    expect(detectIndent("a\r\n  b\r\n")).toBe("  ");
  });

  it("uses 4 spaces when no line is indented", () => {
    expect(detectIndent("")).toBe("    ");
    expect(detectIndent("a\nb")).toBe("    ");
  });
});
