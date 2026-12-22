import { describe, expect, it } from "vitest";
import { formatDate, formatSize, kindOf, SHELL_IMAGE } from "./format";

describe("formatSize", () => {
  it("shows bytes below 1 KB", () => {
    expect(formatSize(0)).toBe("0 bytes");
    expect(formatSize(1023)).toBe("1023 bytes");
  });

  it("shows one decimal below 10 and none from 10", () => {
    expect(formatSize(1024)).toBe("1.0 KB");
    expect(formatSize(1536)).toBe("1.5 KB");
    expect(formatSize(10 * 1024)).toBe("10 KB");
    expect(formatSize(1024 ** 2)).toBe("1.0 MB");
    expect(formatSize(3.5 * 1024 ** 3)).toBe("3.5 GB");
  });

  it("stops at TB", () => {
    expect(formatSize(5 * 1024 ** 4)).toBe("5.0 TB");
    expect(formatSize(2048 * 1024 ** 4)).toBe("2048 TB");
  });
});

describe("formatDate", () => {
  it("is empty when there is no date", () => {
    expect(formatDate(null)).toBe("");
  });

  it("shows a date", () => {
    expect(formatDate(Date.UTC(2026, 0, 15, 12))).toMatch(/2026/);
  });
});

describe("kindOf", () => {
  it("knows folders and names without an extension", () => {
    expect(kindOf(null, true)).toBe("folder");
    expect(kindOf("txt", true)).toBe("folder");
    expect(kindOf(null, false)).toBe("file");
  });

  it.each([
    ["png", "image"],
    ["svg", "image"],
    ["mp4", "video"],
    ["flac", "audio"],
    ["docx", "office"],
    ["xlsx", "office"],
    ["csv", "text"],
    ["md", "text"],
    ["markdown", "text"],
    ["zip", "archive"],
    ["pdf", "pdf"],
    ["exe", "app"],
    ["lnk", "app"],
    ["xyz", "file"],
  ])("%s is %s", (ext, kind) => {
    expect(kindOf(ext, false)).toBe(kind);
  });

  it("treats every Windows-drawn photo format as an image", () => {
    for (const ext of SHELL_IMAGE) expect(kindOf(ext, false)).toBe("image");
  });
});
