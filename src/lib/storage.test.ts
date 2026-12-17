import { beforeEach, describe, expect, it } from "vitest";
import { stored } from "./storage";

beforeEach(() => localStorage.clear());

describe("stored", () => {
  it("gives the saved value", () => {
    localStorage.setItem("textSize", "15");
    localStorage.setItem("pinned", JSON.stringify(["C:\\Users\\Sam"]));
    expect(stored("textSize", 13)).toBe(15);
    expect(stored<string[]>("pinned", [])).toEqual(["C:\\Users\\Sam"]);
  });

  it("gives the fallback when nothing is saved", () => {
    expect(stored("textSize", 13)).toBe(13);
  });

  it("gives the fallback when the saved text is damaged", () => {
    localStorage.setItem("textSize", "{not json");
    expect(stored("textSize", 13)).toBe(13);
  });

  it("keeps a saved false or zero", () => {
    localStorage.setItem("showHidden", "false");
    localStorage.setItem("count", "0");
    expect(stored("showHidden", true)).toBe(false);
    expect(stored("count", 5)).toBe(0);
  });
});
