export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export function formatDate(ms: number | null): string {
  if (ms == null) return "";
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Photo formats the app window can't draw itself (iPhone HEIC, TIFF, camera RAW...).
 * Their pictures come from Windows, the same way Explorer gets them (HEIC needs the
 * free "HEIF Image Extensions" from the Microsoft Store, which most PCs already have).
 */
export const SHELL_IMAGE = [
  "heic",
  "heif",
  "hif",
  "tif",
  "tiff",
  "jxl",
  "dng",
  "cr2",
  "cr3",
  "nef",
  "arw",
  "raf",
  "orf",
  "rw2",
];
const IMAGE = ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif", ...SHELL_IMAGE];
const VIDEO = ["mp4", "webm", "mov", "m4v"];
const AUDIO = ["mp3", "wav", "ogg", "m4a", "flac"];
const CODE = [
  "ts",
  "tsx",
  "js",
  "jsx",
  "py",
  "rs",
  "json",
  "html",
  "css",
  "md",
  "markdown",
  "txt",
  "ps1",
  "bat",
  "cs",
  "c",
  "cpp",
  "h",
  "java",
  "go",
  "yml",
  "yaml",
  "toml",
  "xml",
  "ini",
  "log",
  "csv",
  "mjs",
  "cjs",
  "mts",
  "cts",
  "cc",
  "hpp",
  "htm",
  "psm1",
  "psd1",
  "sql",
];
const ARCHIVE = ["zip", "7z", "rar", "tar", "gz"];
const OFFICE = [
  "doc",
  "docx",
  "docm",
  "dot",
  "dotx",
  "rtf",
  "odt",
  "xls",
  "xlsx",
  "xlsm",
  "xlsb",
  "csv",
  "ods",
  "ppt",
  "pptx",
  "pptm",
  "odp",
  "vsd",
  "vsdx",
  "msg",
  "pub",
  "one",
];

export type Kind = "folder" | "image" | "video" | "audio" | "text" | "archive" | "pdf" | "office" | "app" | "file";

export function kindOf(ext: string | null, isDir: boolean): Kind {
  if (isDir) return "folder";
  if (!ext) return "file";
  if (IMAGE.includes(ext)) return "image";
  if (VIDEO.includes(ext)) return "video";
  if (AUDIO.includes(ext)) return "audio";
  if (OFFICE.includes(ext) && ext !== "csv") return "office";
  if (CODE.includes(ext)) return "text";
  if (ARCHIVE.includes(ext)) return "archive";
  if (ext === "pdf") return "pdf";
  if (["exe", "msi", "lnk"].includes(ext)) return "app";
  return "file";
}
