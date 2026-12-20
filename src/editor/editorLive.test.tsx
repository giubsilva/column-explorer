// Screen tests for the editor tab while it is open (#4): changes by other programs, restored tabs,
// and the question before the window closes or the app quits. CodeMirror is replaced by a text box.
import { emit } from "@tauri-apps/api/event";
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HOME, rustError, SAMPLE_TEXT_FILE } from "../test/fakeBackend";
import { editNotes, typeInto } from "../test/editorTab";
import { NOTES, startApp as start, tabBar } from "../test/startApp";

vi.mock("./cmEditor", () => import("../test/fakeCodeMirror"));

const OTHER_TIME = Date.UTC(2026, 0, 20);
const last = <T,>(list: T[]) => list[list.length - 1];

describe("changes by other programs while the file is open", () => {
  it("watches the file's folder while the tab is open, and stops when it closes", async () => {
    const { fake, user } = await start();
    const explorer = fake.callsOf("watch_folders")[0].pane as string;
    await editNotes(user);
    const editorWatch = () => fake.callsOf("watch_folders").find((c) => c.pane !== explorer);
    await waitFor(() => expect(editorWatch()?.paths).toEqual([HOME]));
    const editorPane = editorWatch()!.pane as string;
    await user.keyboard("{Control>}w{/Control}");
    await waitFor(() => expect(fake.callsOf("watch_folders")).toContainEqual({ pane: editorPane, paths: [] }));
  });

  it("shows a bar when the file changes, and Reload reads it again", async () => {
    const { fake, user } = await start();
    fake.answers.set("file_info", () => ({ ...fakeEntry(), size: 40, modified: OTHER_TIME }));
    await editNotes(user);
    await act(() => emit("dir-changed", HOME));
    const bar = await screen.findByRole("alert");
    expect(bar).toHaveTextContent("notes.txt was changed by another program.");
    await user.click(within(bar).getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(fake.callsOf("read_text_file")).toHaveLength(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows no bar when only another file in the folder changed", async () => {
    const { fake, user } = await start();
    fake.answers.set("file_info", () => ({
      ...fakeEntry(),
      size: SAMPLE_TEXT_FILE.size,
      modified: SAMPLE_TEXT_FILE.modified,
    }));
    await editNotes(user);
    await act(() => emit("dir-changed", HOME));
    await waitFor(() => expect(fake.callsOf("file_info").length).toBeGreaterThan(0));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Keep my version: the next save replaces the changed file without asking again", async () => {
    const { fake, user } = await start();
    fake.answers.set("file_info", () => ({ ...fakeEntry(), size: 40, modified: OTHER_TIME }));
    const box = await editNotes(user);
    await typeInto(user, box, "!");
    await act(() => emit("dir-changed", HOME));
    const bar = await screen.findByRole("alert");
    expect(bar).toHaveTextContent("Reload discards your unsaved changes.");
    await user.click(within(bar).getByRole("button", { name: "Keep my version" }));
    await user.click(box);
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(fake.callsOf("save_text_file")).toHaveLength(1));
    // The save names the version on disk now, so Rust's change check passes.
    expect(fake.callsOf("save_text_file")[0]).toMatchObject({
      request: { size: 40, modified: OTHER_TIME, overwrite: false },
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("a deleted file: Keep my version, then Save makes the file again", async () => {
    const { fake, user } = await start();
    fake.answers.set("file_info", () => rustError("The system cannot find the file specified."));
    const box = await editNotes(user);
    await act(() => emit("dir-changed", HOME));
    const bar = await screen.findByRole("alert");
    expect(bar).toHaveTextContent("was moved or deleted by another program");
    await user.click(within(bar).getByRole("button", { name: "Keep my version" }));
    await typeInto(user, box, "!");
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(fake.callsOf("save_text_file")).toHaveLength(1));
    expect(fake.callsOf("save_text_file")[0]).toMatchObject({ request: { overwrite: true } });
  });
});

describe("restored editor tabs", () => {
  it("reopens an editor tab by its path, and reads the file when the tab is first shown", async () => {
    localStorage.setItem(
      "session",
      JSON.stringify({
        focused: "g1",
        split: 0.5,
        groups: [
          {
            id: "g1",
            active: "p1",
            tabs: [
              { id: "p1", kind: "explorer", base: HOME, path: HOME },
              { id: "p2", kind: "editor", path: NOTES },
            ],
          },
        ],
      }),
    );
    const { fake, user } = await start();
    const tab = tabBar().getByRole("tab", { name: "notes.txt" });
    expect(fake.callsOf("read_text_file")).toEqual([]);
    await user.click(tab);
    expect(await screen.findByLabelText("Text of notes.txt")).toBeInTheDocument();
    expect(fake.callsOf("read_text_file")).toEqual([{ path: NOTES, allowDownload: false }]);
  });
});

describe("closing the window or quitting with unsaved changes", () => {
  it("answers at once when nothing is unsaved", async () => {
    const { fake } = await start();
    await act(() => emit("close-asked", "close"));
    await waitFor(() => expect(fake.callsOf("close_answered")).toEqual([{ proceed: true }]));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("tells Rust about unsaved changes, and asks before the window closes", async () => {
    const { fake, user } = await start();
    const box = await editNotes(user);
    await typeInto(user, box, "!");
    await waitFor(() => expect(last(fake.callsOf("set_unsaved"))).toEqual({ unsaved: true }));

    await act(() => emit("close-asked", "quit"));
    let dialog = within(await screen.findByRole("alertdialog", { name: "Save changes to notes.txt?" }));
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(fake.callsOf("close_answered")).toEqual([{ proceed: false }]));

    await act(() => emit("close-asked", "quit"));
    dialog = within(await screen.findByRole("alertdialog", { name: "Save changes to notes.txt?" }));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(last(fake.callsOf("close_answered"))).toEqual({ proceed: true }));
    expect(fake.callsOf("save_text_file")).toHaveLength(1);
    await waitFor(() => expect(last(fake.callsOf("set_unsaved"))).toEqual({ unsaved: false }));
  });
});

function fakeEntry() {
  return {
    name: "notes.txt",
    path: NOTES,
    isDir: false,
    size: 0,
    modified: null,
    created: null,
    hidden: false,
    extension: "txt",
    sync: null,
  };
}
