// File types for search: what the Type filter offers before a search, and how results are
// grouped after it. One list, so both always agree. In alphabetical order by label.

export interface FileType {
  id: string;
  label: string;
  /** Lower-case extensions without the dot. */
  exts: string[];
}

export const FILE_TYPES: FileType[] = [
  { id: "archives", label: "Archives", exts: ["zip", "7z", "rar", "tar", "gz", "tgz", "bz2", "xz", "iso", "cab"] },
  { id: "audio", label: "Audio", exts: ["mp3", "wav", "m4a", "flac", "ogg", "aac", "wma", "opus"] },
  { id: "cad", label: "CAD drawings", exts: ["dwg", "dxf", "dwf", "rvt", "rfa", "skp", "ifc", "step", "stp"] },
  { id: "excel", label: "Excel", exts: ["xlsx", "xls", "xlsm", "xlsb", "xltx", "xlt", "csv", "ods"] },
  {
    id: "images",
    label: "Images",
    exts: [
      "jpg",
      "jpeg",
      "png",
      "gif",
      "webp",
      "bmp",
      "svg",
      "ico",
      "avif",
      "heic",
      "heif",
      "tif",
      "tiff",
      "dng",
      "cr2",
      "cr3",
      "nef",
      "arw",
      "psd",
    ],
  },
  { id: "pdf", label: "PDF", exts: ["pdf"] },
  { id: "powerpoint", label: "PowerPoint", exts: ["pptx", "ppt", "pptm", "ppsx", "pps", "odp"] },
  {
    id: "text",
    label: "Text & code",
    exts: [
      "txt",
      "md",
      "markdown",
      "log",
      "json",
      "xml",
      "yaml",
      "yml",
      "toml",
      "ini",
      "cfg",
      "html",
      "htm",
      "css",
      "js",
      "mjs",
      "cjs",
      "jsx",
      "ts",
      "mts",
      "cts",
      "tsx",
      "py",
      "rs",
      "c",
      "cpp",
      "cc",
      "h",
      "hpp",
      "cs",
      "java",
      "go",
      "php",
      "rb",
      "sh",
      "ps1",
      "psm1",
      "psd1",
      "bat",
      "cmd",
      "sql",
    ],
  },
  { id: "video", label: "Video", exts: ["mp4", "mov", "m4v", "avi", "mkv", "webm", "wmv", "mpg", "mpeg", "3gp"] },
  { id: "word", label: "Word", exts: ["docx", "doc", "docm", "dotx", "rtf", "odt"] },
];

/** Groups that only appear among results: they can't be searched for by extension. */
export const FOLDERS = { id: "folders", label: "Folders" };
export const OTHER = { id: "other", label: "Other" };

const BY_EXT = new Map(FILE_TYPES.flatMap((t) => t.exts.map((e) => [e, t] as const)));

/** A result's group and its extension (null for folders and names without one). */
export function typeOf(name: string, isDir: boolean): { id: string; label: string; ext: string | null } {
  if (isDir) return { ...FOLDERS, ext: null };
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : null;
  const t = ext ? BY_EXT.get(ext) : undefined;
  return t ? { id: t.id, label: t.label, ext } : { ...OTHER, ext };
}

/** The extensions of the chosen types, for the search itself. */
export const extsOf = (ids: string[]) => FILE_TYPES.filter((t) => ids.includes(t.id)).flatMap((t) => t.exts);

/** Order groups by name, with Other last. */
export const byLabel = (a: string, b: string) =>
  a === OTHER.label ? 1 : b === OTHER.label ? -1 : a.localeCompare(b, undefined, { sensitivity: "base" });
