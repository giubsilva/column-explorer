// Long lists draw only the rows in view (plus a margin), with empty space above and below
// standing in for the rest, so a folder of 50,000 files opens and scrolls as quickly as a
// small one. Short lists draw every row, as before. Rows must all be the same height.

import { useLayoutEffect, useState, type RefObject } from "react";

/** Lists up to this long draw every row. */
export const WINDOW_FROM = 300;
/** Rows drawn beyond each edge of the view, so fast scrolling doesn't show gaps. */
const MARGIN = 25;

export interface Windowed {
  /** Draw rows start..end (end not included). */
  start: number;
  end: number;
  /** Heights of the empty space above and below the drawn rows. */
  top: number;
  bottom: number;
  /** One row's height (0 while every row is drawn). */
  rowH: number;
  on: boolean;
}

/** Which rows of a `count`-long list in the scrolling `box` to draw. */
export function useWindowed(box: RefObject<HTMLElement | null>, count: number, rowSelector: string): Windowed {
  const on = count > WINDOW_FROM;
  const [range, setRange] = useState({ start: 0, end: 80, rowH: 0 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !on) return;
    const update = () => {
      // Measured from a drawn row, so it follows the text and icon size settings.
      const row = el.querySelector<HTMLElement>(rowSelector);
      const h = row?.offsetHeight || 24;
      const first = Math.floor(Math.max(0, el.scrollTop - padTop(el)) / h);
      const start = Math.max(0, first - MARGIN);
      const end = Math.min(count, first + Math.ceil(el.clientHeight / h) + MARGIN);
      setRange((r) => (r.start === start && r.end === end && r.rowH === h ? r : { start, end, rowH: h }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const watch = new ResizeObserver(update);
    watch.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      watch.disconnect();
    };
  }, [box, count, on, rowSelector]);

  if (!on) return { start: 0, end: count, top: 0, bottom: 0, rowH: 0, on };
  const end = Math.min(range.end, count);
  const start = Math.min(range.start, end);
  return { start, end, top: start * range.rowH, bottom: (count - end) * range.rowH, rowH: range.rowH, on };
}

const padTop = (el: HTMLElement) => parseFloat(getComputedStyle(el).paddingTop) || 0;

/** Scroll `box` just enough to show row `index`, drawn or not. */
export function revealRow(box: HTMLElement, index: number, rowH: number) {
  const top = padTop(box) + index * rowH;
  if (top < box.scrollTop) box.scrollTop = top;
  else if (top + rowH > box.scrollTop + box.clientHeight) box.scrollTop = top + rowH - box.clientHeight;
}
