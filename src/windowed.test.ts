import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { revealRow, useWindowed, WINDOW_FROM } from "./windowed";

// jsdom does no layout, so the test sets the box's height and scroll position itself.
const box = (scrollTop: number, clientHeight = 100) => {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientHeight", { value: clientHeight });
  Object.defineProperty(el, "scrollTop", { value: scrollTop, writable: true });
  return el;
};

describe("useWindowed", () => {
  const ref = (el: HTMLElement) => ({ current: el });

  it("draws every row of a short list", () => {
    const { result } = renderHook(() => useWindowed(ref(box(0)), WINDOW_FROM, ".row"));
    expect(result.current).toEqual({ start: 0, end: WINDOW_FROM, top: 0, bottom: 0, rowH: 0, on: false });
  });

  it("draws only the rows in view of a long list, with space for the rest", () => {
    // 10 rows of 24 px fit in a 240 px box; 25 more rows are drawn below as a margin.
    const { result } = renderHook(() => useWindowed(ref(box(0, 240)), 1000, ".row"));
    expect(result.current).toMatchObject({ on: true, start: 0, end: 35, top: 0, rowH: 24 });
    expect(result.current.bottom).toBe((1000 - 35) * 24);
  });

  it("follows the scroll position", () => {
    // Scrolled to row 100: rows 75 to 135 are drawn.
    const { result } = renderHook(() => useWindowed(ref(box(2400, 240)), 1000, ".row"));
    expect(result.current).toMatchObject({ start: 75, end: 135, top: 75 * 24 });
  });
});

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
