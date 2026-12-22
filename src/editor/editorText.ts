// Words and choices for the editor tab that need no screen: which files it opens, labels and messages.
import type { EditorError, Entry, TextEncoding, TextFile } from "../lib/types";
import { kindOf, formatSize } from "../lib/format";
import { baseName } from "../lib/paths";

/** Files that double-click opens in a tab when the setting "Open text files in a tab" is on. */
export const TAB_TYPES = ["txt", "md", "markdown", "json", "log"];

const extOf = (path: string) => {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : null;
};

/** "Edit in tab" is offered for text files (the same list as the text preview). */
export const canEdit = (entry: Pick<Entry, "isDir" | "extension" | "appId">) =>
  !entry.appId && kindOf(entry.extension, entry.isDir) === "text";

/** Double-click opens this file in a tab (setting on). */
export const opensInTab = (entry: Pick<Entry, "isDir" | "extension">) =>
  !entry.isDir && TAB_TYPES.includes(entry.extension ?? "");

export type EditorLanguage = "markdown" | "json" | "text";

export function languageOf(path: string): EditorLanguage {
  const ext = extOf(path);
  if (ext === "md" || ext === "markdown") return "markdown";
  if (ext === "json") return "json";
  return "text";
}

export const LANGUAGE_LABELS: Record<EditorLanguage, string> = {
  markdown: "Markdown",
  json: "JSON",
  text: "Plain text",
};

export const ENCODING_LABELS: Record<TextEncoding, string> = {
  utf8: "UTF-8",
  utf8Bom: "UTF-8 with BOM",
  utf16Le: "UTF-16 LE",
  utf16Be: "UTF-16 BE",
  ansi: "ANSI",
};

/** The reason a file is read-only, for the bar above the text. */
export function readOnlyText(file: TextFile): string | null {
  switch (file.readOnly) {
    case "large":
      return `This file is ${formatSize(file.size)}, so it opened read-only. Files over 5 MB open read-only to keep the app fast.`;
    case "attribute":
      return "This file is read-only. To edit it, clear Read-only in its Properties.";
    case "encoding":
      return "This file uses an older text encoding, or has characters that aren't valid. It opened read-only so that no characters change.";
    default:
      return null;
  }
}

/** The promise from `readTextFile` or `saveTextFile` rejects with an `EditorError`. Anything else is a bug. */
export function asEditorError(e: unknown): EditorError {
  if (e && typeof e === "object" && "kind" in e && typeof e.kind === "string") return e as EditorError;
  return { kind: "io", message: typeof e === "string" ? e : String(e) };
}

/** A message for the user. `size` limits are the ones in src-tauri/src/editor.rs. */
export function editorErrorText(err: EditorError): string {
  switch (err.kind) {
    case "cloud":
      return "This file is online-only. Opening it downloads it to this PC.";
    case "tooLarge":
      return `This file is ${formatSize(err.size)}. Files over 50 MB open only in their default app.`;
    case "binary":
      return "This isn't a text file, so it can't open in the editor.";
    case "notFile":
      return "This isn't a file that the editor can open.";
    case "notOpened":
      return "Open the file again, then save.";
    case "readOnly":
      return "This file is read-only. To edit it, clear Read-only in its Properties.";
    case "changed":
      return "Another program changed this file after you opened it.";
    case "missing":
      return "The file isn't there any more. It may have been moved or deleted.";
    case "io":
      return err.message;
  }
}
