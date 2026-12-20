import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** A tab is at least this wide (tabs.css `.tab` min-width): an arrow scrolls one view less one tab. */
const TAB_MIN = 110;

/**
 * Scrolling for a tab list wider than its bar: the ‹ › arrows, the mouse wheel, and the open tab
 * kept in view. The list's scrollbar is hidden, so without this, hidden tabs cannot be reached.
 */
export function useTabScroll(listRef: RefObject<HTMLDivElement | null>, active: string, count: number) {
  /** Can the list scroll further to the left / to the right? */
  const [can, setCan] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    // 1 px slack: zoomed screens give fractional scroll positions.
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setCan((c) => (c.left === left && c.right === right ? c : { left, right }));
  }, [listRef]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const watch = new ResizeObserver(update);
    watch.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    // An up/down wheel moves the tabs sideways. A touchpad's own sideways move is left to the browser.
    const wheel = (e: WheelEvent) => {
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      watch.disconnect();
      el.removeEventListener("scroll", update);
      el.removeEventListener("wheel", wheel);
    };
  }, [listRef, update]);

  // Opening or closing a tab changes the list's width without a resize of the list box.
  useLayoutEffect(update, [count, update]);

  // Ctrl+Tab, a new tab or a restore can open a tab that is out of view.
  useEffect(() => {
    listRef.current?.querySelector(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [listRef, active, count]);

  const scroll = (dir: -1 | 1) => {
    const el = listRef.current;
    if (!el) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * Math.max(TAB_MIN, el.clientWidth - TAB_MIN), behavior: smooth ? "smooth" : "auto" });
  };

  return { can, scroll };
}
