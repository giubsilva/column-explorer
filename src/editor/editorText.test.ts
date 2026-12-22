import { describe, expect, it } from "vitest";
import type { EditorError, TextFile } from "../lib/types";
import { asEditorError, canEdit, editorErrorText, languageOf, opensInTab, readOnlyText } from "./editorText";

const file = (ext: string | null, isDir = false) => ({ isDir, extension: ext, appId: undefined });

describe("which files the editor opens", () => {
  it("offers Edit in tab for text files only", () => {
    for (const ext of ["txt", "md", "markdown", "json", "log", "ps1", "csv", "yaml"]) {
      expect(canEdit(file(ext))).toBe(true);
    }
    for (const ext of ["pdf", "docx", "png", "zip", "exe", null]) expect(canEdit(file(ext))).toBe(false);
    expect(canEdit(file(null, true))).toBe(false);
    expect(canEdit({ isDir: false, extension: "txt", appId: "Sam.App" })).toBe(false);
  });

  it("opens only .txt, .md, .markdown, .json and .log in a tab on double-click", () => {
    expect(["txt", "md", "markdown", "json", "log"].every((x) => opensInTab(file(x)))).toBe(true);
    expect(opensInTab(file("ps1"))).toBe(false);
    expect(opensInTab(file("txt", true))).toBe(false);
  });

  it("picks colours for Markdown and JSON, from the extension in any case", () => {
    expect(languageOf("C:\\Users\\Sam\\README.MD")).toBe("markdown");
    expect(languageOf("C:\\Users\\Sam\\notes.markdown")).toBe("markdown");
    expect(languageOf("C:\\Users\\Sam\\a.b\\settings.json")).toBe("json");
    expect(languageOf("C:\\Users\\Sam\\app.log")).toBe("text");
    expect(languageOf("C:\\Users\\Sam\\.gitignore")).toBe("text");
  });
});

describe("messages", () => {
  it("has a message for every error", () => {
    const errors: EditorError[] = [
      { kind: "cloud" },
      { kind: "binary" },
      { kind: "notFile" },
      { kind: "notOpened" },
      { kind: "readOnly" },
      { kind: "changed" },
      { kind: "missing" },
      { kind: "tooLarge", size: 60 * 1024 * 1024 },
      { kind: "io", message: "Access is denied." },
    ];
    for (const e of errors) expect(editorErrorText(e)).toMatch(/\w/);
    expect(editorErrorText({ kind: "tooLarge", size: 60 * 1024 * 1024 })).toContain("60");
    expect(editorErrorText({ kind: "io", message: "Access is denied." })).toBe("Access is denied.");
  });

  it("turns anything that is not an editor error into one", () => {
    expect(asEditorError({ kind: "changed" })).toEqual({ kind: "changed" });
    expect(asEditorError("Access is denied.")).toEqual({ kind: "io", message: "Access is denied." });
    expect(asEditorError(null)).toEqual({ kind: "io", message: "null" });
  });

  it("says why a file is read-only", () => {
    const base: TextFile = {
      text: "",
      encoding: "utf8",
      lineEnding: "crlf",
      mixedLineEndings: false,
      size: 48 * 1024 * 1024,
      modified: null,
      readOnly: null,
    };
    expect(readOnlyText(base)).toBeNull();
    expect(readOnlyText({ ...base, readOnly: "large" })).toContain("48");
    expect(readOnlyText({ ...base, readOnly: "attribute" })).toContain("Properties");
    expect(readOnlyText({ ...base, readOnly: "encoding" })).toContain("encoding");
  });
});
