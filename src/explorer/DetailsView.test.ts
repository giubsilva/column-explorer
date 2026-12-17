import { describe, expect, it } from "vitest";
import type { Entry } from "../lib/types";
import { sortEntries, typeLabel } from "./DetailsView";

const entry = (name: string, more: Partial<Entry> = {}): Entry => ({
  name,
  path: `C:\\Test\\${name}`,
  isDir: false,
  size: 0,
  modified: null,
  created: null,
  hidden: false,
  extension: name.includes(".") ? name.split(".").pop()!.toLowerCase() : null,
  sync: null,
  ...more,
});
const dir = (name: string) => entry(name, { isDir: true, extension: null });
const names = (list: Entry[]) => list.map((e) => e.name);

describe("sortEntries", () => {
  const list = [entry("file10.txt"), dir("Zeta"), entry("File2.txt"), dir("alpha"), entry("b.md")];

  it("sorts by name, folders first, numbers in number order, case ignored", () => {
    expect(names(sortEntries(list, { key: "name", asc: true }))).toEqual([
      "alpha",
      "Zeta",
      "b.md",
      "File2.txt",
      "file10.txt",
    ]);
  });

  it("keeps folders first when the order is reversed", () => {
    expect(names(sortEntries(list, { key: "name", asc: false }))).toEqual([
      "Zeta",
      "alpha",
      "file10.txt",
      "File2.txt",
      "b.md",
    ]);
  });

  it("mixes folders and files when folders first is off", () => {
    expect(names(sortEntries(list, { key: "name", asc: true, foldersFirst: false }))).toEqual([
      "alpha",
      "b.md",
      "File2.txt",
      "file10.txt",
      "Zeta",
    ]);
  });

  it("sorts by size, then by name for equal sizes", () => {
    const sized = [entry("c.txt", { size: 5 }), entry("a.txt", { size: 9 }), entry("b.txt", { size: 5 })];
    expect(names(sortEntries(sized, { key: "size", asc: true }))).toEqual(["b.txt", "c.txt", "a.txt"]);
  });

  it("puts items without a date first when sorting by date", () => {
    const dated = [entry("new.txt", { modified: 2000 }), entry("none.txt"), entry("old.txt", { modified: 1000 })];
    expect(names(sortEntries(dated, { key: "modified", asc: true }))).toEqual(["none.txt", "old.txt", "new.txt"]);
  });

  it("sorts by type", () => {
    const typed = [entry("z.txt"), entry("a.pdf"), entry("m.md")];
    expect(names(sortEntries(typed, { key: "type", asc: true }))).toEqual(["m.md", "a.pdf", "z.txt"]);
  });

  it("does not change the list it gets", () => {
    const copy = [...list];
    sortEntries(list, { key: "name", asc: true });
    expect(list).toEqual(copy);
  });
});

describe("typeLabel", () => {
  it("names the kind of item", () => {
    expect(typeLabel(entry("Calculator", { appId: "calc" }))).toBe("App");
    expect(typeLabel(dir("Photos"))).toBe("File folder");
    expect(typeLabel(entry("report.pdf"))).toBe("PDF File");
    expect(typeLabel(entry("README"))).toBe("File");
  });
});
