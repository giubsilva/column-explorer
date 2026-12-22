// Each language really loads (the files are not replaced here, unlike in the screen tests).
import { EditorState } from "@codemirror/state";
import { LanguageDescription, LanguageSupport, syntaxTree } from "@codemirror/language";
import { describe, expect, it } from "vitest";
import { codeLanguages, loadLanguage } from "./cmLanguages";
import { LANGUAGE_LABELS, type EditorLanguage } from "./editorLanguages";

describe("editor languages", () => {
  it("loads every language and parses a line of text with it", async () => {
    const languages = (Object.keys(LANGUAGE_LABELS) as EditorLanguage[]).filter((l) => l !== "text");
    for (const language of languages) {
      const support = await loadLanguage(language);
      expect(support, language).toBeInstanceOf(LanguageSupport);
      const state = EditorState.create({ doc: "a = 1 # x", extensions: [support!] });
      expect(syntaxTree(state).length, language).toBeGreaterThan(0);
    }
  });

  it("has no language for plain text", async () => {
    expect(await loadLanguage("text")).toBeNull();
  });

  it("finds the language of a Markdown code block by the name after ```", () => {
    const find = (info: string) => LanguageDescription.matchLanguageName(codeLanguages, info, true)?.name;
    expect(find("ts")).toBe("TypeScript");
    expect(find("python")).toBe("Python");
    expect(find("C#")).toBe("C#");
    expect(find("c++")).toBe("C++");
    expect(find("pwsh")).toBe("PowerShell");
    expect(find("JSON")).toBe("JSON");
    expect(find("shell")).toBeUndefined();
  });
});
