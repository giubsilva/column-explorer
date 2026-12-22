// Languages of the editor tab (#106): which file types get colours, and their names in the status line.
// Only the editor imports this file, so the start-up JavaScript does not grow with it.
import { baseName } from "../lib/paths";

export const LANGUAGE_LABELS = {
  markdown: "Markdown",
  json: "JSON",
  javascript: "JavaScript",
  jsx: "JavaScript JSX",
  typescript: "TypeScript",
  tsx: "TypeScript JSX",
  python: "Python",
  rust: "Rust",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  java: "Java",
  go: "Go",
  html: "HTML",
  css: "CSS",
  xml: "XML",
  yaml: "YAML",
  toml: "TOML",
  ini: "INI",
  powershell: "PowerShell",
  sql: "SQL",
  text: "Plain text",
} as const;

/** The editor's colours and rules for a file. "text" has none. Each language loads only when needed (cmLanguages.ts). */
export type EditorLanguage = keyof typeof LANGUAGE_LABELS;

/** File extension → language. Files not listed (.txt, .log, .csv, .bat) are plain text. */
const BY_EXT: Record<string, Exclude<EditorLanguage, "text">> = {
  md: "markdown",
  markdown: "markdown",
  json: "json",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  py: "python",
  rs: "rust",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  hpp: "cpp",
  cs: "csharp",
  java: "java",
  go: "go",
  html: "html",
  htm: "html",
  css: "css",
  xml: "xml",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  ini: "ini",
  ps1: "powershell",
  psm1: "powershell",
  psd1: "powershell",
  sql: "sql",
};
// A Map, so that a name such as "constructor" finds nothing.
export const LANGUAGE_BY_EXT: ReadonlyMap<string, Exclude<EditorLanguage, "text">> = new Map(Object.entries(BY_EXT));

const extOf = (path: string) => {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : null;
};

export function languageOf(path: string): EditorLanguage {
  const ext = extOf(path);
  return (ext && LANGUAGE_BY_EXT.get(ext)) || "text";
}

/**
 * The indent that the file already uses: a tab, or 2, 4 or 8 spaces. New lines and Tab use it, so an edit does not
 * mix indents. A file with no indented lines gets 4 spaces.
 */
export function detectIndent(text: string): string {
  let tabs = 0;
  let spaces = 0;
  const steps = new Map<number, number>();
  let last = 0;
  for (const line of text.split("\n", 5000)) {
    if (!line.trim()) continue;
    if (line.startsWith("\t")) {
      tabs++;
      continue;
    }
    const width = line.length - line.trimStart().length;
    if (width > 0) spaces++;
    const step = width - last;
    if (step === 2 || step === 4 || step === 8) steps.set(step, (steps.get(step) ?? 0) + 1);
    last = width;
  }
  if (tabs > spaces) return "\t";
  let best = 4;
  for (const [step, count] of steps) if (count > (steps.get(best) ?? 0)) best = step;
  return " ".repeat(best);
}
