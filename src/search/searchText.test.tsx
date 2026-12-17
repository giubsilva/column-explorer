import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SearchHit } from "../lib/types";
import { extOf, score, searchable, termsOf, Words } from "./searchText";

const hit = (name: string, folder = "C:\\Users\\Sam", line?: [number, string]): SearchHit => ({
  path: `${folder}\\${name}`,
  name,
  isDir: false,
  hidden: false,
  cloud: false,
  line,
});

describe("termsOf", () => {
  it("splits words and keeps quoted phrases whole", () => {
    expect(termsOf('Budget  "site plan" 2026')).toEqual(["budget", "site plan", "2026"]);
    expect(termsOf("  ")).toEqual([]);
  });
});

describe("extOf", () => {
  it("gives the extension in lower case, or null", () => {
    expect(extOf("Report.PDF")).toBe("pdf");
    expect(extOf("README")).toBeNull();
    expect(extOf(".gitignore")).toBeNull();
  });
});

describe("score", () => {
  it("puts an exact name first, then names that start with the search", () => {
    const exact = score(hit("budget.xlsx"), "budget");
    const starts = score(hit("budget 2026.xlsx"), "budget");
    const inside = score(hit("old budget.xlsx"), "budget");
    expect(exact).toBeGreaterThan(starts);
    expect(starts).toBeGreaterThan(inside);
  });

  it("puts a name match above a match inside the file", () => {
    expect(score(hit("budget.xlsx"), "budget")).toBeGreaterThan(
      score(hit("budget.xlsx", undefined, [3, "x"]), "budget"),
    );
  });

  it("puts a shorter path first when all else is equal", () => {
    const near = score(hit("notes.md", "C:\\A"), "notes");
    const far = score(hit("notes.md", "C:\\A\\Very\\Deep\\Folder"), "notes");
    expect(near).toBeGreaterThan(far);
  });
});

describe("searchable", () => {
  it("knows which places can be searched as a folder", () => {
    expect(searchable("C:\\Users")).toBe(true);
    expect(searchable("\\\\server\\share")).toBe(true);
    expect(searchable("apps:")).toBe(false);
    expect(searchable(null)).toBe(false);
  });
});

describe("Words", () => {
  it("marks each search word in the text, case ignored", () => {
    expect(renderToStaticMarkup(<Words text="Site Plan 2026" query="plan site" />)).toBe(
      '<mark class="match">Site</mark><span> </span><mark class="match">Plan</mark><span> 2026</span>',
    );
  });

  it("shows plain text without a query", () => {
    expect(renderToStaticMarkup(<Words text="Site plan" query="" />)).toBe("Site plan");
  });
});
