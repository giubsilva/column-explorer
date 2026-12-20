// Screen tests for the search panel. Added before SearchPanel.tsx is split (step 5).
import { emit } from "@tauri-apps/api/event";
import { act, screen, waitFor, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { FakeBackend } from "../test/fakeBackend";
import { DOCS, startApp } from "../test/startApp";

const hit = (path: string, isDir = false) => ({
  path,
  name: path.slice(path.lastIndexOf("\\") + 1),
  isDir,
  hidden: false,
  cloud: false,
});

/** Opens the panel, types `query`, and answers the search with `hits`. */
async function search(user: UserEvent, fake: FakeBackend, query: string, hits: ReturnType<typeof hit>[]) {
  await user.keyboard("{Control>}{Shift>}F{/Shift}{/Control}");
  const panel = await screen.findByRole("dialog", { name: "Search" });
  const before = fake.callsOf("search_start").length;
  await user.type(within(panel).getByPlaceholderText(/^Search/), query);
  await waitFor(() => expect(fake.callsOf("search_start").length).toBeGreaterThan(before));
  await answer(fake, hits);
  return within(panel);
}

/** The newest search the app started. */
const lastSearch = (fake: FakeBackend) => {
  const all = fake.callsOf("search_start");
  return all[all.length - 1];
};

/** Answers the newest search. */
async function answer(fake: FakeBackend, hits: ReturnType<typeof hit>[]) {
  const { id } = lastSearch(fake) as { id: number };
  await act(async () => {
    await emit("search-hits", { id, hits });
    await emit("search-done", { id, total: hits.length, engines: ["walk"], ms: 3, stopped: false, error: null });
  });
}

describe("search panel", () => {
  it("gives the search box, the busy sign and the Clear button names that screen readers say", async () => {
    const { fake, user } = await startApp();
    await user.keyboard("{Control>}{Shift>}F{/Shift}{/Control}");
    const panel = within(await screen.findByRole("dialog", { name: "Search" }));
    const box = panel.getByRole("textbox", { name: "Search for" });
    await user.type(box, "plan");
    await waitFor(() => expect(fake.callsOf("search_start")).toHaveLength(1));
    expect(panel.getByRole("img", { name: "Searching" })).toBeInTheDocument();
    await answer(fake, []);
    await user.click(panel.getByRole("button", { name: "Clear search" }));
    expect(box).toHaveValue("");
    expect(box).toHaveFocus();
  });

  it("shows one type of result when its chip is picked", async () => {
    const { fake, user } = await startApp();
    const panel = await search(user, fake, "plan", [hit(`${DOCS}\\Plan.xlsx`), hit(`${DOCS}\\Plan.pdf`)]);
    expect(await panel.findByTitle(`${DOCS}\\Plan.xlsx`)).toBeInTheDocument();
    await user.click(panel.getByRole("button", { name: /^PDF\s*1$/ }));
    await waitFor(() => expect(panel.queryByTitle(`${DOCS}\\Plan.xlsx`)).not.toBeInTheDocument());
    expect(panel.getByTitle(`${DOCS}\\Plan.pdf`)).toBeInTheDocument();
  });

  it("drops the old results as soon as the search changes, and late ones too (#24)", async () => {
    const { fake, user } = await startApp();
    const panel = await search(user, fake, "plan", [hit(`${DOCS}\\Plan.xlsx`)]);
    expect(await panel.findByTitle(`${DOCS}\\Plan.xlsx`)).toBeInTheDocument();
    const { id: oldId } = lastSearch(fake) as { id: number };
    await user.keyboard("s");
    expect(panel.queryByTitle(`${DOCS}\\Plan.xlsx`)).not.toBeInTheDocument();
    await waitFor(() => expect(lastSearch(fake)).toMatchObject({ query: "plans" }));
    await act(() => emit("search-hits", { id: oldId, hits: [hit(`${DOCS}\\Old.pdf`)] }));
    await answer(fake, [hit(`${DOCS}\\Plans.pdf`)]);
    expect(await panel.findByTitle(`${DOCS}\\Plans.pdf`)).toBeInTheDocument();
    expect(panel.queryByTitle(`${DOCS}\\Old.pdf`)).not.toBeInTheDocument();
  });

  it("picks the first result when another group of results is shown (#24)", async () => {
    const { fake, user } = await startApp();
    const hits = [hit(`${DOCS}\\Plan.xlsx`), hit(`${DOCS}\\Plan.pdf`), hit(`${DOCS}\\Plan notes.pdf`)];
    const panel = await search(user, fake, "plan", hits);
    await panel.findByTitle(`${DOCS}\\Plan.xlsx`);
    await user.keyboard("{ArrowDown}");
    await user.click(panel.getByRole("button", { name: /^PDF\s*2$/ }));
    const rows = document.querySelectorAll(".sr-row");
    await waitFor(() => expect(rows[0]).toHaveClass("on"));
    expect(rows[1]).not.toHaveClass("on");
  });

  it("searches again for files only, and everywhere with Alt+3", async () => {
    const { fake, user } = await startApp();
    const panel = await search(user, fake, "plan", []);
    await user.click(panel.getByRole("radio", { name: /Files/ }));
    await waitFor(() => expect(lastSearch(fake)).toMatchObject({ query: "plan", only: "files" }));
    await user.keyboard("{Alt>}3{/Alt}");
    await waitFor(() => expect(lastSearch(fake)).toMatchObject({ kind: "all" }));
  });

  it("searches only the file types picked in the type menu", async () => {
    const { fake, user } = await startApp();
    const panel = await search(user, fake, "plan", []);
    await user.click(panel.getByRole("button", { name: /Any type/ }));
    await user.click(panel.getByRole("menuitemcheckbox", { name: /^PDF/ }));
    await waitFor(() => expect(lastSearch(fake)).toMatchObject({ exts: ["pdf"] }));
  });

  it("opens a folder result in the files with Enter, and closes", async () => {
    const { fake, user } = await startApp();
    const panel = await search(user, fake, "docu", [hit(DOCS, true)]);
    expect(await panel.findByTitle(DOCS)).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Path" })).toHaveValue(DOCS));
  });

  it("closes with Esc", async () => {
    const { fake, user } = await startApp();
    await search(user, fake, "plan", []);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).not.toBeInTheDocument());
  });
});
