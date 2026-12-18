// Tab bar scrolling: the ‹ › arrows, the wheel, and the open tab kept in view.
// jsdom has no layout, so each test gives the tab list the widths it needs.
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TabBar, type TabInfo } from "./TabBar";

const tabs: TabInfo[] = Array.from({ length: 12 }, (_, i) => ({
  id: `t${i}`,
  title: `Folder ${i}`,
  tooltip: `C:\\Users\\Sam\\Folder ${i}`,
  shell: null,
}));

function bar(active = "t0") {
  const props = {
    tabs,
    renaming: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
    onNew: vi.fn(),
    onNewMenu: vi.fn(),
    onMenu: vi.fn(),
    onStartRename: vi.fn(),
    onRename: vi.fn(),
  };
  const view = render(<TabBar {...props} active={active} />);
  return { view, props, list: screen.getByRole("tablist", { name: "Tabs" }) };
}

/**
 * Gives the list a width, a content width and a scroll position, then tells it that it scrolled.
 * Returns the list's `scrollBy`, to see what the arrows asked for.
 */
function layout(list: HTMLElement, width: number, content: number) {
  let left = 0;
  Object.defineProperty(list, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(list, "scrollWidth", { configurable: true, value: content });
  Object.defineProperty(list, "scrollLeft", {
    configurable: true,
    get: () => left,
    set: (v: number) => (left = Math.max(0, Math.min(v, content - width))),
  });
  const scrollBy = vi.fn();
  list.scrollBy = scrollBy;
  fireEvent.scroll(list);
  return scrollBy;
}

const left = () => screen.queryByTitle("Scroll tabs left");
const right = () => screen.queryByTitle("Scroll tabs right");

describe("tab bar scrolling", () => {
  it("shows no arrows when the tabs fit", () => {
    const { list } = bar();
    layout(list, 1000, 1000);
    expect(left()).not.toBeInTheDocument();
    expect(right()).not.toBeInTheDocument();
  });

  it("shows the arrows when the tabs do not fit, and turns off the one at the end", () => {
    const { list } = bar();
    layout(list, 400, 1300);
    expect(left()).toBeDisabled();
    expect(right()).toBeEnabled();

    list.scrollLeft = 900;
    fireEvent.scroll(list);
    expect(left()).toBeEnabled();
    expect(right()).toBeDisabled();
  });

  it("scrolls about one view of tabs for each arrow", async () => {
    const { list } = bar();
    const scrollBy = layout(list, 400, 1300);
    await userEvent.click(right()!);
    expect(scrollBy).toHaveBeenCalledWith({ left: 290, behavior: "smooth" });
  });

  it("keeps the arrows out of the Tab order and away from screen readers", () => {
    const { list } = bar();
    layout(list, 400, 1300);
    expect(right()).toHaveAttribute("tabindex", "-1");
    expect(screen.queryByRole("button", { name: /Scroll tabs/ })).not.toBeInTheDocument();
  });

  it("moves the tabs sideways with an up/down wheel, and leaves a sideways wheel to the browser", () => {
    const { list } = bar();
    layout(list, 400, 1300);
    fireEvent.wheel(list, { deltaY: 120 });
    expect(list.scrollLeft).toBe(120);
    fireEvent.wheel(list, { deltaX: 50, deltaY: 10 });
    expect(list.scrollLeft).toBe(120);
  });

  it("brings the open tab into view when it changes", () => {
    const seen = vi.spyOn(Element.prototype, "scrollIntoView");
    const { view, props } = bar("t0");
    seen.mockClear();
    view.rerender(<TabBar {...props} active="t11" />);
    expect(seen).toHaveBeenCalledOnce();
    expect(seen.mock.contexts[0]).toBe(screen.getByRole("tab", { name: "Folder 11" }));
  });
});
