// Screen tests: the whole app with a fake Rust side (src/test/fakeBackend.ts).
// They act like a user (clicks and keys) and find things by their text, title or role,
// so they keep working when the code is split into smaller files.
import { emit } from "@tauri-apps/api/event";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "./App";
import { fakeBackend, HOME, rustError } from "../test/fakeBackend";

const DOCS = `${HOME}\\Documents`;
const NOTES = `${HOME}\\notes.txt`;

/** Starts the app on Home with a few made-up files, and waits for the first folder. */
async function start(more: string[] = []) {
  const fake = fakeBackend([`${DOCS}\\Budget 2026.xlsx`, `${DOCS}\\Report.pdf`, `${HOME}\\Pictures\\`, NOTES, ...more]);
  const user = userEvent.setup();
  const view = render(<App />);
  await screen.findByTitle("Documents");
  return { fake, user, view };
}

/** A row in the column view. Rows show the full name as their tooltip. */
const row = (name: string) => screen.queryByTitle(name);

/** The tab bar. It has no ARIA tab roles yet, so it is found by its class. */
const tabBar = () => within(document.querySelector<HTMLElement>(".tabbar")!);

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
  it("asks first, and does nothing when the user says no", async () => {
    const { fake, user } = await start();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(row("notes.txt")!);
    await user.keyboard("{Delete}");
    expect(ask).toHaveBeenCalledWith('Move "notes.txt" to the Recycle Bin?');
    expect(fake.callsOf("delete_to_trash")).toEqual([]);
    expect(row("notes.txt")).toBeInTheDocument();
  });

  it("moves the item to the Recycle Bin when the user says yes", async () => {
    const { fake, user } = await start();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(row("notes.txt")!);
    await user.keyboard("{Delete}");
    await waitFor(() => expect(row("notes.txt")).not.toBeInTheDocument());
    expect(fake.callsOf("delete_to_trash")).toEqual([{ paths: [NOTES] }]);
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
    const { user, view } = await start();
    await user.click(row("Documents")!);
    // Ctrl+Enter opens the selected folder in a new tab.
    await user.keyboard("{Control>}{Enter}{/Control}");
    // Two tabs: the first one now shows Documents too, because it was selected there.
    await waitFor(() => expect(tabBar().getAllByTitle(DOCS)).toHaveLength(2));
    // The app saves the tabs one second after a change.
    await waitFor(() => expect(localStorage.getItem("session")).toContain("Documents"), { timeout: 3000 });

    view.unmount();
    render(<App />);
    await waitFor(() => expect(tabBar().getAllByTitle(DOCS)).toHaveLength(2));
  });
});
