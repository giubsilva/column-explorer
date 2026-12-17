import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sort } from "./components/DetailsView";

// folderSort.ts reads localStorage when it loads, so each test loads a fresh copy.
const load = async () => {
  vi.resetModules();
  return import("./folderSort");
};
const saved = () => JSON.parse(localStorage.getItem("folderSorts") ?? "{}") as Record<string, Sort>;

beforeEach(() => {
  localStorage.clear();
});

describe("DEFAULT_SORT", () => {
  it("is name, A to Z, folders first", async () => {
    const { DEFAULT_SORT } = await load();
    expect(DEFAULT_SORT).toEqual({ key: "name", asc: true, foldersFirst: true });
  });

  it("keeps the order saved by older versions", async () => {
    localStorage.setItem("sort", JSON.stringify({ key: "size", asc: false }));
    const { DEFAULT_SORT } = await load();
    expect(DEFAULT_SORT).toEqual({ key: "size", asc: false });
  });
});

describe("setFolderSort and sortOf", () => {
  it("remembers one folder's order, whatever its spelling", async () => {
    const { setFolderSort, sortOf, DEFAULT_SORT } = await load();
    setFolderSort("C:\\Users\\Sam", (s) => ({ ...s, key: "size" }));
    expect(sortOf(saved(), "c:/users/sam/").key).toBe("size");
    expect(sortOf(saved(), "C:\\Users")).toBe(DEFAULT_SORT);
  });

  it("ignores an empty folder", async () => {
    const { setFolderSort } = await load();
    setFolderSort("", (s) => ({ ...s, key: "size" }));
    expect(localStorage.getItem("folderSorts")).toBeNull();
  });

  it("forgets the folder sorted longest ago after 1000 folders", async () => {
    const { setFolderSort } = await load();
    for (let i = 0; i <= 1000; i++) setFolderSort(`C:\\F${i}`, (s) => s);
    const keys = Object.keys(saved());
    expect(keys).toHaveLength(1000);
    expect(keys).not.toContain("c:\\f0");
    expect(keys).toContain("c:\\f1000");
  });

  it("counts a sorted folder as new again", async () => {
    const { setFolderSort } = await load();
    for (let i = 0; i < 1000; i++) setFolderSort(`C:\\F${i}`, (s) => s);
    setFolderSort("C:\\F0", (s) => s);
    setFolderSort("C:\\New", (s) => s);
    const keys = Object.keys(saved());
    expect(keys).toContain("c:\\f0");
    expect(keys).not.toContain("c:\\f1");
  });

  it("still works when storage is full", async () => {
    const { setFolderSort } = await load();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    expect(() => setFolderSort("C:\\Users", (s) => s)).not.toThrow();
  });
});
