import { describe, expect, it } from "vitest";
import { applySizes, currentIconSize, DEFAULT_ICON, DEFAULT_TEXT, ICON_SIZES, stepSize, TEXT_SIZES } from "./sizes";

describe("stepSize", () => {
  it("moves one size up or down", () => {
    expect(stepSize(TEXT_SIZES, 13, 1)).toBe(15);
    expect(stepSize(TEXT_SIZES, 13, -1)).toBe(12);
  });

  it("stops at the smallest and the largest size", () => {
    expect(stepSize(TEXT_SIZES, 12, -1)).toBe(12);
    expect(stepSize(TEXT_SIZES, 20, 1)).toBe(20);
  });

  it("moves to the nearest size from a value between two sizes", () => {
    expect(stepSize(TEXT_SIZES, 14, 1)).toBe(15);
    expect(stepSize(TEXT_SIZES, 14, -1)).toBe(13);
  });

  it("moves a size beyond either end to that end (#32)", () => {
    // Larger than the largest choice: smaller goes to the largest, bigger stays there.
    expect(stepSize(TEXT_SIZES, 24, -1)).toBe(20);
    expect(stepSize(TEXT_SIZES, 24, 1)).toBe(20);
    // Smaller than the smallest choice.
    expect(stepSize(TEXT_SIZES, 10, 1)).toBe(12);
    expect(stepSize(TEXT_SIZES, 10, -1)).toBe(12);
    expect(stepSize(ICON_SIZES, 64, -1)).toBe(40);
  });

  it("has its lists in order from small to large", () => {
    for (const list of [TEXT_SIZES, ICON_SIZES]) {
      const px = list.map((s) => s.px);
      expect(px).toEqual([...px].sort((a, b) => a - b));
    }
  });

  it("has the defaults in its lists", () => {
    expect(TEXT_SIZES.some((s) => s.px === DEFAULT_TEXT)).toBe(true);
    expect(ICON_SIZES.some((s) => s.px === DEFAULT_ICON)).toBe(true);
  });
});

describe("applySizes", () => {
  it("puts the sizes into CSS and remembers the icon size", () => {
    applySizes(15, 24);
    const s = document.documentElement.style;
    expect(s.getPropertyValue("--ui-font")).toBe("15px");
    expect(s.getPropertyValue("--icon")).toBe("24px");
    expect(Number(s.getPropertyValue("--text-scale"))).toBeCloseTo(15 / 13);
    expect(currentIconSize()).toBe(24);
  });
});
