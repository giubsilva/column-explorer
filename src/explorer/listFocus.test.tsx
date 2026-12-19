// Screen readers follow the keyboard in the file lists (#68): the active list holds focus and
// names the current row with aria-activedescendant.
import { renderHook, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HOME } from "../test/fakeBackend";
import { row, startApp } from "../test/startApp";
import { useListFocus } from "./listFocus";
import type { Windowed } from "./windowed";

/** The list holds focus and names exactly one drawn row, the selected one. */
function expectNamesCurrentRow(list: HTMLElement) {
  expect(list).toHaveFocus();
  const id = list.getAttribute("aria-activedescendant");
  expect(id).toBeTruthy();
  const current = document.getElementById(id!);
  expect(list).toContainElement(current);
  expect(current).toHaveAttribute("aria-selected", "true");
  const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
  expect(new Set(ids).size).toBe(ids.length);
}

/** If the list names a row, that row is drawn inside it. */
function expectNamedRowDrawn(list: HTMLElement) {
  const id = list.getAttribute("aria-activedescendant");
  if (id) expect(list).toContainElement(document.getElementById(id));
}

const home = () => screen.getByRole("listbox", { name: "Sam" });

describe("keyboard focus in the file lists (#68)", () => {
  it("keeps focus on the column and names each row as you move", async () => {
    const { user } = await startApp();
    await waitFor(() => expect(home()).toHaveFocus());
    for (let n = 0; n < 3; n++) {
      await user.keyboard("{ArrowDown}");
      expectNamesCurrentRow(home());
    }
  });

  it("moves focus to the next column with the right arrow", async () => {
    const { user } = await startApp();
    await user.click(row("Documents")!);
    await user.keyboard("{ArrowRight}");
    const docs = await screen.findByRole("listbox", { name: "Documents" });
    await waitFor(() => expect(docs).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expectNamesCurrentRow(docs);
  });

  it("does the same in the details view", async () => {
    const { user } = await startApp();
    await user.keyboard("{Control>}{Shift>}[Digit2]{/Shift}{/Control}");
    const grid = await screen.findByRole("grid", { name: "Sam" });
    await waitFor(() => expect(grid).toHaveFocus());
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expectNamesCurrentRow(grid);
  });

  it("never takes focus from the filter box, and gets it back when you leave", async () => {
    const { user } = await startApp();
    const filter = screen.getByRole("textbox", { name: "Filter" });
    await user.click(filter);
    await user.keyboard("no");
    expect(filter).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(home()).toHaveFocus();
  });

  it("gets focus back after a rename", async () => {
    const { user } = await startApp();
    await user.click(row("notes.txt")!);
    await user.keyboard("{F2}");
    expect(await screen.findByDisplayValue("notes.txt")).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(home()).toHaveFocus());
    expectNamesCurrentRow(home());
  });

  it("gets focus back from the sidebar (Escape) and with F6", async () => {
    const { user } = await startApp();
    await user.keyboard("{Control>}{Shift>}e{/Shift}{/Control}");
    expect(screen.getByRole("navigation")).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    expect(home()).toHaveFocus();

    await user.keyboard("{F6}");
    expect(screen.getByRole("navigation")).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{F6}");
    await waitFor(() => expect(home()).toHaveFocus());
  });

  it("gets focus back when a right-click menu closes", async () => {
    const { user } = await startApp();
    await user.click(row("notes.txt")!);
    await user.keyboard("{Shift>}{F10}{/Shift}");
    await waitFor(() => expect(document.activeElement?.closest(".context-menu")).toBeTruthy());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(home()).toHaveFocus());
  });

  it("names only drawn rows in a long folder", async () => {
    const big = Array.from({ length: 400 }, (_, n) => `${HOME}\\Big\\file${String(n).padStart(3, "0")}.txt`);
    const { user } = await startApp(big);
    await user.click(row("Big")!);
    await user.keyboard("{ArrowRight}");
    const list = await screen.findByRole("listbox", { name: "Big" });
    await waitFor(() => expect(list).toHaveFocus());
    for (const key of ["{ArrowDown}", "{End}", "{ArrowUp}", "{Home}", "{PageDown}"]) {
      await user.keyboard(key);
      expect(list).toHaveFocus();
      expectNamedRowDrawn(list);
    }
  });
});

describe("useListFocus", () => {
  const win = (start: number, end: number): Windowed => ({ start, end, top: 0, bottom: 0, rowH: 24, on: true });
  const box = { current: document.createElement("div") };

  it("names the current row only while it is drawn", () => {
    const { result, rerender } = renderHook(({ cursor }) => useListFocus(box, true, cursor, win(10, 20), false), {
      initialProps: { cursor: 15 },
    });
    expect(result.current.listProps["aria-activedescendant"]).toBe(result.current.rowId(15));
    rerender({ cursor: 25 });
    expect(result.current.listProps["aria-activedescendant"]).toBeUndefined();
    rerender({ cursor: -1 });
    expect(result.current.listProps["aria-activedescendant"]).toBeUndefined();
  });

  it("names no row while a name is edited", () => {
    const { result } = renderHook(() => useListFocus(box, true, 15, win(10, 20), true));
    expect(result.current.listProps["aria-activedescendant"]).toBeUndefined();
  });

  it("puts only the active list in the Tab order", () => {
    expect(renderHook(() => useListFocus(box, true, 0, win(0, 5), false)).result.current.listProps.tabIndex).toBe(0);
    expect(renderHook(() => useListFocus(box, false, 0, win(0, 5), false)).result.current.listProps.tabIndex).toBe(-1);
  });
});

describe("Gallery roles (#68)", () => {
  it("shows the photos as a list and marks the shown one", async () => {
    const { user } = await startApp([`${HOME}\\Pictures\\beach.jpg`, `${HOME}\\Pictures\\hills.jpg`]);
    await user.click(row("Pictures")!);
    await user.click(await screen.findByTitle("hills.jpg"));
    await user.keyboard("{Control>}g{/Control}");
    const list = await screen.findByRole("list", { name: "Photos and videos" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items.filter((i) => i.getAttribute("aria-current") === "true").map((i) => i.textContent)).toEqual([
      "hills.jpg",
    ]);
  });
});
