// Screen tests: the whole app with a fake Rust side (src/test/fakeBackend.ts).
// They act like a user (clicks and keys) and find things by their text, title or role,
// so they keep working when the code is split into smaller files.
import { emit } from "@tauri-apps/api/event";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";
import { fakeBackend, HOME, rustError } from "../test/fakeBackend";
import { DOCS, NOTES, row, startApp as start, tabBar } from "../test/startApp";

describe("start-up", () => {
  it("opens Home, lists its items and shows the sidebar", async () => {
    const { fake } = await start();
    expect(row("Pictures")).toBeInTheDocument();
    expect(row("notes.txt")).toBeInTheDocument();
    // Sidebar items show their path as the tooltip.
    expect(screen.getAllByTitle(HOME).length).toBeGreaterThan(0);
    expect(screen.getByTitle("C:\\")).toBeInTheDocument();
    expect(fake.callsOf("list_dir")[0]).toMatchObject({ path: HOME });
    expect(fake.unknown).toEqual([]);
  });

  it("shows an error in the column when a folder cannot be read", async () => {
    const fake = fakeBackend([]);
    fake.answers.set("list_dir", () => rustError("Access is denied."));
    render(<App />);
    expect(await screen.findByText("Access is denied.")).toBeInTheDocument();
  });
});

describe("folders", () => {
  it("shows a folder's items in the next column when it is selected", async () => {
    const { user } = await start();
    await user.click(row("Documents")!);
    expect(await screen.findByTitle("Report.pdf")).toBeInTheDocument();
    expect(row("Budget 2026.xlsx")).toBeInTheDocument();
  });

  it("filters the list while the user types", async () => {
    const { user } = await start();
    await user.keyboard("pic");
    await waitFor(() => expect(row("notes.txt")).not.toBeInTheDocument());
    expect(row("Pictures")).toBeInTheDocument();
  });

  it("switches to the details view with Ctrl+Shift+2", async () => {
    const { user } = await start();
    await user.keyboard("{Control>}{Shift>}[Digit2]{/Shift}{/Control}");
    expect(await screen.findByText("Date modified")).toBeInTheDocument();
    expect(screen.getByText("notes.txt")).toBeInTheDocument();
  });
});

describe("rename and new folder", () => {
  it("renames the selected item with F2", async () => {
    const { fake, user } = await start();
    await user.click(row("notes.txt")!);
    await user.keyboard("{F2}");
    const box = await screen.findByDisplayValue("notes.txt");
    await user.clear(box);
    await user.type(box, "todo.txt{Enter}");
    expect(await screen.findByTitle("todo.txt")).toBeInTheDocument();
    expect(fake.callsOf("rename_path")).toEqual([{ path: NOTES, newName: "todo.txt" }]);
    expect(row("notes.txt")).not.toBeInTheDocument();
  });

  it("gives the rename box a name that screen readers say", async () => {
    const { user } = await start();
    await user.click(row("notes.txt")!);
    await user.keyboard("{F2}");
    expect(await screen.findByRole("textbox", { name: "Name" })).toHaveValue("notes.txt");
  });

  it("keeps the item and shows the reason when a rename fails", async () => {
    const { fake, user } = await start();
    fake.answers.set("rename_path", () => rustError('"Pictures" already exists here.'));
    await user.click(row("notes.txt")!);
    await user.keyboard("{F2}");
    const box = await screen.findByDisplayValue("notes.txt");
    await user.clear(box);
    await user.type(box, "Pictures{Enter}");
    expect(await screen.findByText('"Pictures" already exists here.')).toBeInTheDocument();
    expect(row("notes.txt")).toBeInTheDocument();
  });

  it("makes a new folder with Ctrl+Shift+N and opens its name for editing", async () => {
    const { fake, user } = await start();
    await user.keyboard("{Control>}{Shift>}N{/Shift}{/Control}");
    expect(await screen.findByDisplayValue("New folder")).toHaveFocus();
    expect(fake.callsOf("create_folder")).toEqual([{ parent: HOME, name: "New folder" }]);
    await user.keyboard("{Escape}");
    expect(await screen.findByTitle("New folder")).toBeInTheDocument();
  });
});

describe("delete", () => {
  /** Selects notes.txt, presses Delete and returns the dialog that asks. */
  async function askToDelete(user: Awaited<ReturnType<typeof start>>["user"]) {
    await user.click(row("notes.txt")!);
    await user.keyboard("{Delete}");
    return within(await screen.findByRole("alertdialog", { name: "Move to Recycle Bin?" }));
  }

  it("asks first, and does nothing when the user selects Cancel", async () => {
    const { fake, user } = await start();
    const dialog = await askToDelete(user);
    expect(dialog.getByText('"notes.txt" goes to the Recycle Bin. You can restore it from there.')).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(fake.callsOf("delete_to_trash")).toEqual([]);
    expect(row("notes.txt")).toBeInTheDocument();
  });

  it("does nothing when the user presses Esc", async () => {
    const { fake, user } = await start();
    await askToDelete(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(fake.callsOf("delete_to_trash")).toEqual([]);
  });

  it("starts on Move to Recycle Bin, so Enter moves the item there", async () => {
    const { fake, user } = await start();
    const dialog = await askToDelete(user);
    expect(dialog.getByRole("button", { name: "Move to Recycle Bin" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(row("notes.txt")).not.toBeInTheDocument());
    expect(fake.callsOf("delete_to_trash")).toEqual([{ paths: [NOTES] }]);
  });
});

describe("delete permanently (Shift+Delete)", () => {
  /** Selects notes.txt, presses Shift+Delete and returns the dialog that asks. */
  async function askToDeleteForGood(user: Awaited<ReturnType<typeof start>>["user"]) {
    await user.click(row("notes.txt")!);
    await user.keyboard("{Shift>}{Delete}{/Shift}");
    return within(await screen.findByRole("alertdialog", { name: "Delete permanently?" }));
  }

  it("asks with the safe choice first, so Enter alone deletes nothing", async () => {
    const { fake, user } = await start();
    const dialog = await askToDeleteForGood(user);
    expect(dialog.getByText(`Permanently delete "notes.txt"? You can't undo this.`)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(fake.callsOf("delete_permanently")).toEqual([]);
    expect(row("notes.txt")).toBeInTheDocument();
  });

  it("deletes for good, not to the Recycle Bin, when the user confirms", async () => {
    const { fake, user } = await start();
    const dialog = await askToDeleteForGood(user);
    await user.click(dialog.getByRole("button", { name: "Delete permanently" }));
    await waitFor(() => expect(row("notes.txt")).not.toBeInTheDocument());
    expect(fake.callsOf("delete_permanently")).toEqual([{ paths: [NOTES] }]);
    expect(fake.callsOf("delete_to_trash")).toEqual([]);
  });

  it("shows the reason when an item could not be deleted", async () => {
    const { fake, user } = await start();
    fake.answers.set("delete_permanently", () => rustError(`${NOTES}: The file is open in another program.`));
    const dialog = await askToDeleteForGood(user);
    await user.click(dialog.getByRole("button", { name: "Delete permanently" }));
    expect(await screen.findByText(/The file is open in another program/)).toBeInTheDocument();
  });
});

describe("search", () => {
  it("searches as the user types and groups the results by type", async () => {
    const { fake, user } = await start();
    await user.keyboard("{Control>}{Shift>}F{/Shift}{/Control}");
    const panel = await screen.findByRole("dialog", { name: "Search" });
    await user.type(within(panel).getByPlaceholderText(/^Search/), "budget");
    await waitFor(() => expect(fake.callsOf("search_start")).toHaveLength(1));
    const { id, query } = fake.callsOf("search_start")[0] as { id: number; query: string };
    expect(query).toBe("budget");

    const hit = (name: string) => ({ path: `${DOCS}\\${name}`, name, isDir: false, hidden: false, cloud: false });
    await act(async () => {
      await emit("search-hits", { id, hits: [hit("Budget 2026.xlsx"), hit("Budget notes.pdf")] });
      await emit("search-done", { id, total: 2, engines: ["walk"], ms: 5, stopped: false, error: null });
    });

    const chips = await screen.findByRole("group", { name: "Show results of one type" });
    expect(within(chips).getByRole("button", { name: /^All\s*2$/ })).toBeInTheDocument();
    expect(within(chips).getByRole("button", { name: /^Excel\s*1$/ })).toBeInTheDocument();
    expect(within(chips).getByRole("button", { name: /^PDF\s*1$/ })).toBeInTheDocument();
  });
});

describe("tabs", () => {
  it("brings the tabs back after a restart", async () => {
    const { user, view, App: SameApp } = await start();
    await user.click(row("Documents")!);
    // Ctrl+Enter opens the selected folder in a new tab.
    await user.keyboard("{Control>}{Enter}{/Control}");
    // Two tabs: the first one now shows Documents too, because it was selected there.
    await waitFor(() => expect(tabBar().getAllByTitle(DOCS)).toHaveLength(2));
    // The app saves the tabs one second after a change.
    await waitFor(() => expect(localStorage.getItem("session")).toContain("Documents"), { timeout: 3000 });

    view.unmount();
    // The same modules as before: this window still owns the saved tabs.
    render(<SameApp />);
    await waitFor(() => expect(tabBar().getAllByTitle(DOCS)).toHaveLength(2));
  });

  it("starts a restored tab when it is first shown (#24)", async () => {
    const { user, view, App: SameApp } = await start();
    await user.click(row("Documents")!);
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(tabBar().getAllByTitle(DOCS)).toHaveLength(2));
    await waitFor(() => expect(localStorage.getItem("session")).toContain("Documents"), { timeout: 3000 });
    view.unmount();
    render(<SameApp />);
    // The new tab (Documents only) is open; the first tab (Home, then Documents) waits until it is shown.
    await waitFor(() => expect(tabBar().getAllByTitle(DOCS)).toHaveLength(2));
    expect(screen.queryByRole("listbox", { name: "Sam", hidden: true })).not.toBeInTheDocument();
    await user.click(tabBar().getAllByTitle(DOCS)[0]);
    expect(await screen.findByRole("listbox", { name: "Sam" })).toBeInTheDocument();
  });
});
