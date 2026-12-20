// Screen tests for one file pane: right-click menus, Sort menu, history and keys.
// Added before ExplorerPane is split into smaller files (step 5), so the split can prove it changed nothing.
import { emit } from "@tauri-apps/api/event";
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HOME } from "../test/fakeBackend";
import { DOCS, menu, NOTES, row, startApp } from "../test/startApp";

/** The empty space below the rows of column `i`: right-click there for the folder's menu. */
const columnSpace = (i: number) => document.querySelectorAll<HTMLElement>(".column-fill")[i];

describe("right-click menu on a file", () => {
  it("offers the file's actions", async () => {
    const { user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    for (const name of [/^Open with/, /^Copy as path/, /^Properties/, /^Rename/, /^Compress to ZIP file/]) {
      expect(menu().getByRole("button", { name })).toBeInTheDocument();
    }
  });

  it("starts a rename", async () => {
    const { user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    await user.click(menu().getByRole("button", { name: /^Rename/ }));
    expect(await screen.findByDisplayValue("notes.txt")).toHaveFocus();
  });

  it("asks before Delete, then moves the file to the Recycle Bin", async () => {
    const { fake, user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    await user.click(menu().getAllByRole("button", { name: /^Delete/ })[0]);
    const dialog = await screen.findByRole("alertdialog", { name: "Move to Recycle Bin?" });
    expect(fake.callsOf("delete_to_trash")).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Move to Recycle Bin" }));
    await waitFor(() => expect(fake.callsOf("delete_to_trash")).toEqual([{ paths: [NOTES] }]));
  });

  it("offers Delete permanently only on Shift+right-click", async () => {
    const { fake, user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    expect(menu().queryByRole("button", { name: /^Delete permanently/ })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.keyboard("{Shift>}");
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    await user.keyboard("{/Shift}");
    await user.click(menu().getByRole("button", { name: /^Delete permanently/ }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete permanently?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(fake.callsOf("delete_permanently")).toEqual([{ paths: [NOTES] }]));
  });

  it("opens Windows' Properties", async () => {
    const { fake, user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    await user.click(menu().getByRole("button", { name: /^Properties/ }));
    await waitFor(() => expect(fake.callsOf("show_properties")).toEqual([{ path: NOTES }]));
  });

  it("opens with Shift+F10 for the selected item", async () => {
    const { user } = await startApp();
    await user.click(row("notes.txt")!);
    await user.keyboard("{Shift>}{F10}{/Shift}");
    expect(menu().getByRole("button", { name: /^Rename/ })).toBeInTheDocument();
  });
});

describe("right-click menu on a folder's empty space", () => {
  it("makes a new folder from New → Folder", async () => {
    const { fake, user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: columnSpace(0) });
    await user.click(menu().getByRole("button", { name: /^New/ }));
    await user.click(await screen.findByRole("button", { name: /^Folder/ }));
    await waitFor(() => expect(fake.callsOf("create_folder")).toEqual([{ parent: HOME, name: "New folder" }]));
  });

  it("offers Paste only after a copy, and pastes into that folder", async () => {
    const { fake, user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: columnSpace(0) });
    expect(menu().getByRole("button", { name: /^Paste/ })).toBeDisabled();
    await user.keyboard("{Escape}");

    await user.click(row("notes.txt")!);
    await user.keyboard("{Control>}c{/Control}");
    await user.click(row("Documents")!);
    await screen.findByTitle("Report.pdf");
    await user.pointer({ keys: "[MouseRight]", target: columnSpace(1) });
    await user.click(menu().getByRole("button", { name: /^Paste/ }));

    await waitFor(() => expect(fake.callsOf("paste_items")).toEqual([{ paths: [NOTES], dest: DOCS, cut: false }]));
    await waitFor(() => expect(screen.getAllByTitle("notes.txt")).toHaveLength(2));
  });
});

describe("Sort menu", () => {
  it("sorts the folder by size and remembers it", async () => {
    const { user } = await startApp();
    await user.click(screen.getByTitle("Sort"));
    await user.click(menu().getByRole("button", { name: /^Size/ }));
    await waitFor(() => expect(localStorage.getItem("folderSorts")).toContain('"size"'));
  });
});

describe("history and keys", () => {
  it("goes back and forward with Alt+Left and Alt+Right", async () => {
    const { user } = await startApp();
    await user.click(row("Documents")!);
    await screen.findByTitle("Report.pdf");
    await user.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    await waitFor(() => expect(row("Report.pdf")).not.toBeInTheDocument());
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(await screen.findByTitle("Report.pdf")).toBeInTheDocument();
  });

  it("pastes into an empty folder with the keyboard only", async () => {
    const { fake, user } = await startApp();
    const path = screen.getByRole("textbox", { name: "Path" });
    await user.click(row("notes.txt")!);
    await user.keyboard("{Control>}c{/Control}");
    // Pictures is empty. → moves the keyboard into it, so Ctrl+V pastes there.
    await user.keyboard("{ArrowUp}");
    await waitFor(() => expect(path).toHaveValue(`${HOME}\\Pictures`));
    await user.keyboard("{ArrowRight}");
    // The empty folder's column is now the active one, so its "Empty" text is highlighted.
    expect(screen.getByText("Empty").closest(".column")).toHaveClass("active");
    await user.keyboard("{Control>}v{/Control}");
    await waitFor(() =>
      expect(fake.callsOf("paste_items")).toEqual([{ paths: [NOTES], dest: `${HOME}\\Pictures`, cut: false }]),
    );
  });

  it("makes a new folder inside an empty folder with the keyboard only", async () => {
    const { fake, user } = await startApp();
    const path = screen.getByRole("textbox", { name: "Path" });
    await user.click(row("notes.txt")!);
    await user.keyboard("{ArrowUp}");
    await waitFor(() => expect(path).toHaveValue(`${HOME}\\Pictures`));
    await user.keyboard("{ArrowRight}");
    await user.keyboard("{Control>}{Shift>}N{/Shift}{/Control}");
    await waitFor(() =>
      expect(fake.callsOf("create_folder")).toEqual([{ parent: `${HOME}\\Pictures`, name: "New folder" }]),
    );
  });

  it("goes to the folder above with Backspace", async () => {
    const { fake, user } = await startApp();
    await user.keyboard("{Backspace}");
    await waitFor(() => expect(fake.callsOf("list_dir").some((a) => a.path === "C:\\Users")).toBe(true));
    expect(await screen.findByTitle("Sam")).toBeInTheDocument();
  });

  it("moves the selection with the arrow keys and opens a folder in the next column", async () => {
    const { user } = await startApp();
    // Name order, folders first: Documents, Pictures, notes.txt.
    await user.click(row("notes.txt")!);
    const path = screen.getByRole("textbox", { name: "Path" });
    await user.keyboard("{ArrowUp}");
    // Pictures is selected and open: the path box shows it.
    await waitFor(() => expect(path).toHaveValue(`${HOME}\\Pictures`));
    await user.keyboard("{ArrowUp}");
    // Documents is selected: its files show in the next column.
    expect(await screen.findByTitle("Report.pdf")).toBeInTheDocument();
  });
});

describe("changes that come from typing or from outside (#24)", () => {
  it("picks the best match while the user types, without opening it", async () => {
    const { user } = await startApp();
    const home = screen.getByRole("listbox", { name: "Sam" });
    await user.keyboard("not");
    await waitFor(() =>
      expect(within(home).getByRole("option", { name: "notes.txt" })).toHaveAttribute("aria-selected", "true"),
    );
    expect(screen.getByRole("textbox", { name: "Path" })).toHaveValue(HOME);
  });

  it("reloads an open folder that changed outside the app", async () => {
    const { fake } = await startApp();
    fake.add(`${HOME}\\new.txt`);
    await act(() => emit("dir-changed", HOME));
    expect(await screen.findByTitle("new.txt")).toBeInTheDocument();
  });

  it("ignores a change in a folder that is not open", async () => {
    const { fake } = await startApp();
    const before = fake.callsOf("list_dir").length;
    await act(() => emit("dir-changed", "C:\\Elsewhere"));
    expect(fake.callsOf("list_dir")).toHaveLength(before);
  });
});

describe("screen reader roles (#34)", () => {
  it("shows each column as a list of options, named after its folder", async () => {
    const { user } = await startApp();
    const home = screen.getByRole("listbox", { name: "Sam" });
    expect(home).toHaveAttribute("aria-multiselectable", "true");
    const notes = within(home).getByRole("option", { name: "notes.txt" });
    expect(notes).toHaveAttribute("aria-selected", "false");
    expect(notes).toHaveAttribute("aria-setsize", "3");
    expect(notes).toHaveAttribute("aria-posinset", "3");
    await user.click(notes);
    expect(notes).toHaveAttribute("aria-selected", "true");
    // The folder's arrow is not part of its name.
    expect(within(home).getByRole("option", { name: "Documents" })).toBeInTheDocument();
  });

  it("marks every item picked with Ctrl as selected", async () => {
    const { user } = await startApp();
    await user.click(row("notes.txt")!);
    await user.keyboard("{Control>}");
    await user.click(row("Pictures")!);
    await user.keyboard("{/Control}");
    const selected = within(screen.getByRole("listbox", { name: "Sam" })).getAllByRole("option", { selected: true });
    expect(selected.map((o) => o.title)).toEqual(["Pictures", "notes.txt"]);
  });

  it("reads an empty folder's message as the list's description", async () => {
    const { user } = await startApp();
    await user.click(row("Pictures")!);
    expect(await screen.findByRole("listbox", { name: "Pictures" })).toHaveAccessibleDescription("Empty");
  });

  it("keeps the name box heard while renaming", async () => {
    const { user } = await startApp();
    await user.click(row("notes.txt")!);
    await user.keyboard("{F2}");
    const box = await screen.findByDisplayValue("notes.txt");
    // An option's content is hidden from screen readers, so the row is not an option now.
    expect(box.closest('[role="option"]')).toBeNull();
    expect(screen.getByRole("listbox", { name: "Sam" })).toContainElement(box);
  });

  it("shows the details view as a grid with sortable column headers", async () => {
    const { user } = await startApp();
    await user.keyboard("{Control>}{Shift>}[Digit2]{/Shift}{/Control}");
    const grid = await screen.findByRole("grid", { name: "Sam" });
    expect(grid).toHaveAttribute("aria-rowcount", "4");
    expect(within(grid).getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "ascending");
    await user.click(within(grid).getByRole("button", { name: "Size" }));
    expect(within(grid).getByRole("columnheader", { name: "Size" })).toHaveAttribute("aria-sort", "ascending");
    expect(within(grid).getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "none");

    const notes = within(grid).getByRole("row", { name: /^notes\.txt/ });
    expect(notes).toHaveAttribute("aria-selected", "false");
    await user.click(notes);
    expect(notes).toHaveAttribute("aria-selected", "true");
    expect(within(notes).getAllByRole("gridcell")).toHaveLength(5);
  });
});
