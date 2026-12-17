import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fuzzyFilter, fuzzyMatch, Highlight } from "./fuzzy";

describe("fuzzyMatch", () => {
  it("matches every item when the query is empty", () => {
    expect(fuzzyMatch("notes.txt", "  ")).toEqual({ score: 0, positions: [] });
  });

  it("matches a run of letters, in any case", () => {
    expect(fuzzyMatch("Budget 2026.xlsx", "BUD")?.positions).toEqual([0, 1, 2]);
  });

  it("matches letters in order", () => {
    const m = fuzzyMatch("Budget 2026.xlsx", "bdgt");
    expect(m).not.toBeNull();
    expect(m?.positions).toHaveLength(4);
  });

  it("needs every word, in any order", () => {
    expect(fuzzyMatch("Budget 2026.xlsx", "2026 bud")).not.toBeNull();
    expect(fuzzyMatch("Budget 2026.xlsx", "bud 2027")).toBeNull();
  });

  it("gives no match when letters are missing", () => {
    expect(fuzzyMatch("notes.txt", "xyz")).toBeNull();
  });

  it("scores the start of a word above the middle", () => {
    const start = fuzzyMatch("plan.txt", "plan")!;
    const middle = fuzzyMatch("explanation", "plan")!;
    expect(start.score).toBeGreaterThan(middle.score);
  });
});

describe("fuzzyFilter", () => {
  const names = ["Old budget.txt", "Budget.txt", "Photos", "budget notes.md"];

  it("returns the same list for an empty query", () => {
    expect(fuzzyFilter(names, " ", (n) => n)).toBe(names);
  });

  it("keeps only matches, best first", () => {
    const out = fuzzyFilter(names, "bud", (n) => n);
    expect(out).not.toContain("Photos");
    expect(out[0]).toBe("Budget.txt");
  });

  it("keeps the original order for equal scores", () => {
    expect(fuzzyFilter(["a1", "a2", "a3"], "a", (n) => n)).toEqual(["a1", "a2", "a3"]);
  });
});

describe("Highlight", () => {
  it("marks the matched letters", () => {
    expect(renderToStaticMarkup(<Highlight text="Budget.txt" query="bud" />)).toBe(
      '<mark class="match">Bud</mark><span>get.txt</span>',
    );
  });

  it("shows plain text without a query or a match", () => {
    expect(renderToStaticMarkup(<Highlight text="Budget.txt" />)).toBe("Budget.txt");
    expect(renderToStaticMarkup(<Highlight text="Budget.txt" query="xyz" />)).toBe("Budget.txt");
  });
});
