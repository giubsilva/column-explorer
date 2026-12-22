// Languages for the editor tab (#106). Each import() below is its own small file: a language loads only when a file
// of that type opens, so the editor file does not grow with each language. Decision 0014.
import { LanguageDescription, LanguageSupport, StreamLanguage, type StreamParser } from "@codemirror/language";
import { LANGUAGE_BY_EXT, LANGUAGE_LABELS, type EditorLanguage } from "./editorLanguages";

type CodeLanguage = Exclude<EditorLanguage, "text">;

/** Languages without a Lezer grammar use the older stream parsers. */
const stream = async (parser: Promise<StreamParser<unknown>>) =>
  new LanguageSupport(StreamLanguage.define(await parser));

const LOADERS: Record<CodeLanguage, () => Promise<LanguageSupport>> = {
  markdown: () =>
    import("@codemirror/lang-markdown").then((m) => m.markdown({ base: m.markdownLanguage, codeLanguages })),
  json: () => import("@codemirror/lang-json").then((m) => m.json()),
  javascript: () => import("@codemirror/lang-javascript").then((m) => m.javascript()),
  jsx: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })),
  typescript: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true })),
  tsx: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true, typescript: true })),
  python: () => import("@codemirror/lang-python").then((m) => m.python()),
  rust: () => import("@codemirror/lang-rust").then((m) => m.rust()),
  c: () => import("@codemirror/lang-cpp").then((m) => m.cpp()),
  cpp: () => import("@codemirror/lang-cpp").then((m) => m.cpp()),
  csharp: () => stream(import("@codemirror/legacy-modes/mode/clike").then((m) => m.csharp)),
  java: () => import("@codemirror/lang-java").then((m) => m.java()),
  go: () => import("@codemirror/lang-go").then((m) => m.go()),
  html: () => import("@codemirror/lang-html").then((m) => m.html()),
  css: () => import("@codemirror/lang-css").then((m) => m.css()),
  xml: () => import("@codemirror/lang-xml").then((m) => m.xml()),
  yaml: () => import("@codemirror/lang-yaml").then((m) => m.yaml()),
  toml: () => stream(import("@codemirror/legacy-modes/mode/toml").then((m) => m.toml)),
  // The properties parser has no comment mark; INI files use ";", so Ctrl+/ can comment lines.
  ini: () =>
    stream(
      import("@codemirror/legacy-modes/mode/properties").then((m) => ({
        ...m.properties,
        languageData: { commentTokens: { line: ";" } },
      })),
    ),
  powershell: () => stream(import("@codemirror/legacy-modes/mode/powershell").then((m) => m.powerShell)),
  sql: () => import("@codemirror/lang-sql").then((m) => m.sql()),
};

/** Other names after ``` in Markdown, besides the language's label, id and file extensions. */
const MORE_NAMES: Partial<Record<CodeLanguage, string[]>> = {
  cpp: ["c++"],
  csharp: ["c#"],
  powershell: ["pwsh", "ps"],
  javascript: ["node"],
};

/** Code blocks in Markdown files get colours too. Each block's language loads only when a block names it. */
export const codeLanguages: LanguageDescription[] = (Object.keys(LOADERS) as CodeLanguage[])
  .filter((l) => l !== "markdown")
  .map((l) => {
    const extensions = [...LANGUAGE_BY_EXT].filter(([, lang]) => lang === l).map(([ext]) => ext);
    return LanguageDescription.of({
      name: LANGUAGE_LABELS[l],
      alias: [l, ...extensions, ...(MORE_NAMES[l] ?? [])],
      extensions,
      load: LOADERS[l],
    });
  });

/** The colours and rules for a language, or null for plain text. */
export function loadLanguage(language: EditorLanguage): Promise<LanguageSupport | null> {
  return language === "text" ? Promise.resolve(null) : LOADERS[language]();
}
