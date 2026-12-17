import { describe, expect, it } from "vitest";
import { revealRow } from "./windowed";

// jsdom does no layout, so the test sets the box's height and scroll position itself.
const box = (scrollTop: number, clientHeight = 100) => {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientHeight", { value: clientHeight });
  Object.defineProperty(el, "scrollTop", { value: scrollTop, writable: true });
  return el;
};

describe("revealRow", () => {
  it("scrolls down just enough to show a row below the view", () => {
    const el = box(0);
    revealRow(el, 10, 20);
    expect(el.scrollTop).toBe(120);
  });

  it("scrolls up to a row above the view", () => {
    const el = box(120);
    revealRow(el, 2, 20);
    expect(el.scrollTop).toBe(40);
  });

  it("does not scroll when the row is already in view", () => {
    const el = box(120);
    revealRow(el, 6, 20);
    expect(el.scrollTop).toBe(120);
  });
});
