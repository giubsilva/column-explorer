// Screen tests for the editor tab (#4). CodeMirror does not run in jsdom, so a text box takes its place:
// the tests check what the app does around the editor (open, save, questions), not CodeMirror itself.
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EditorOptions } from "./cmEditor";
import { editorError, SAMPLE_TEXT_FILE } from "../test/fakeBackend";
import { menu, NOTES, row, startApp as start, tabBar } from "../test/startApp";

vi.mock("./cmEditor", () => ({
  createEditor: (o: EditorOptions) => {
    const box = document.createElement("textarea");
    box.value = o.text;
    box.readOnly = o.readOnly;
    box.setAttribute("aria-label", o.label);
    o.parent.append(box);
    let saved = o.text;
    box.addEventListener("input", () => o.onDirty(box.value !== saved));
    return {
      snapshot: () => {
        const text = box.value;
        return {
          text,
          saved: () => {
            saved = text;
            o.onDirty(box.value !== saved);
          },
        };
      },
      focus: () => box.focus(),
      find: () => {},
      destroy: () => box.remove(),
    };
  },
}));

type User = Awaited<ReturnType<typeof start>>["user"];

async function editNotes(user: User) {
  await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
  await user.click(menu().getByRole("button", { name: /^Edit in tab/ }));
  return screen.findByLabelText<HTMLTextAreaElement>("Text of notes.txt");
}

async function typeInto(user: User, box: HTMLTextAreaElement, text: string) {
  await user.click(box);
  await user.keyboard(`{End}${text}`);
}

describe("editor tab", () => {
  it("opens a text file in a tab from the right-click menu", async () => {
    const { fake, user } = await start();
    const box = await editNotes(user);
    expect(box.value).toBe("Sample text.");
    expect(tabBar().getByRole("tab", { name: "notes.txt", selected: true })).toBeInTheDocument();
    expect(screen.getByText("UTF-8")).toBeInTheDocument();
    expect(screen.getByText("CRLF")).toBeInTheDocument();
    expect(fake.callsOf("read_text_file")).toEqual([{ path: NOTES, allowDownload: false }]);
    expect(fake.unknown).toEqual([]);
  });

  it("does not offer Edit in tab for a file that is not text", async () => {
    const { user } = await start();
    await user.click(row("Documents")!);
    await user.pointer({ keys: "[MouseRight]", target: await screen.findByTitle("Report.pdf") });
    expect(menu().queryByRole("button", { name: /^Edit in tab/ })).not.toBeInTheDocument();
    expect(menu().getByRole("button", { name: /^Open with/ })).toBeInTheDocument();
  });

  it("shows the open tab again instead of opening the file twice", async () => {
    const { fake, user } = await start();
    await editNotes(user);
    await user.click(tabBar().getAllByRole("tab")[0]);
    await editNotes(user);
    expect(tabBar().getAllByRole("tab", { name: "notes.txt" })).toHaveLength(1);
    expect(fake.callsOf("read_text_file")).toHaveLength(1);
  });

  it("marks unsaved changes and saves with Ctrl+S in the file's own encoding", async () => {
    const { fake, user } = await start();
    const box = await editNotes(user);
    await typeInto(user, box, " More.");
    expect(tabBar().getByRole("tab", { name: "notes.txt, unsaved changes" })).toBeInTheDocument();
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(fake.callsOf("save_text_file")).toHaveLength(1));
    expect(fake.callsOf("save_text_file")[0]).toEqual({
      request: {
        path: NOTES,
        text: "Sample text. More.",
        encoding: "utf8",
        lineEnding: "crlf",
        size: SAMPLE_TEXT_FILE.size,
        modified: SAMPLE_TEXT_FILE.modified,
        overwrite: false,
      },
    });
    expect(await tabBar().findByRole("tab", { name: "notes.txt" })).toBeInTheDocument();
    expect(screen.getByText("Saved notes.txt.")).toBeInTheDocument();
  });

  it("asks before a tab with unsaved changes closes: Cancel keeps it, Don't save closes it", async () => {
    const { fake, user } = await start();
    const box = await editNotes(user);
    await typeInto(user, box, "!");
    await user.keyboard("{Control>}w{/Control}");
    let dialog = within(await screen.findByRole("alertdialog", { name: "Save changes to notes.txt?" }));
    expect(dialog.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(tabBar().getByRole("tab", { name: "notes.txt, unsaved changes" })).toBeInTheDocument();

    await user.keyboard("{Control>}w{/Control}");
    dialog = within(await screen.findByRole("alertdialog", { name: "Save changes to notes.txt?" }));
    await user.click(dialog.getByRole("button", { name: "Don't save" }));
    await waitFor(() => expect(tabBar().queryByRole("tab", { name: /notes\.txt/ })).not.toBeInTheDocument());
    expect(fake.callsOf("save_text_file")).toEqual([]);
  });

  it("saves, then closes, when the user selects Save in the question", async () => {
    const { fake, user } = await start();
    const box = await editNotes(user);
    await typeInto(user, box, "!");
    await user.keyboard("{Control>}w{/Control}");
    const dialog = within(await screen.findByRole("alertdialog", { name: "Save changes to notes.txt?" }));
    await user.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(tabBar().queryByRole("tab", { name: /notes\.txt/ })).not.toBeInTheDocument());
    expect(fake.callsOf("save_text_file")).toHaveLength(1);
  });

  it("never replaces changes by another program unless the user chooses to", async () => {
    const { fake, user } = await start();
    fake.answers.set("save_text_file", (args) =>
      (args.request as { overwrite: boolean }).overwrite
        ? { size: 20, modified: Date.UTC(2026, 0, 17) }
        : editorError({ kind: "changed" }),
    );
    const box = await editNotes(user);
    await typeInto(user, box, "!");
    await user.keyboard("{Control>}s{/Control}");
    let dialog = within(await screen.findByRole("alertdialog", { name: "notes.txt was changed by another program" }));
    // The safe choice comes first: Enter alone replaces nothing.
    expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(fake.callsOf("save_text_file")).toHaveLength(1);
    expect(tabBar().getByRole("tab", { name: "notes.txt, unsaved changes" })).toBeInTheDocument();

    await user.click(box);
    await user.keyboard("{Control>}s{/Control}");
    dialog = within(await screen.findByRole("alertdialog", { name: "notes.txt was changed by another program" }));
    await user.click(dialog.getByRole("button", { name: "Replace the file" }));
    await waitFor(() => expect(fake.callsOf("save_text_file")).toHaveLength(3));
    expect(fake.callsOf("save_text_file")[2]).toMatchObject({ request: { overwrite: true } });
    expect(await tabBar().findByRole("tab", { name: "notes.txt" })).toBeInTheDocument();
  });

  it("opens a large file read-only and says why", async () => {
    const { fake, user } = await start();
    fake.answers.set("read_text_file", () => ({ ...SAMPLE_TEXT_FILE, size: 48 * 1024 * 1024, readOnly: "large" }));
    const box = await editNotes(user);
    expect(box.readOnly).toBe(true);
    expect(screen.getByRole("status")).toHaveTextContent("opened read-only");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Read-only")).toBeInTheDocument();
  });

  it("explains why a file cannot open, and offers its default app", async () => {
    const { fake, user } = await start();
    fake.answers.set("read_text_file", () => editorError({ kind: "binary" }));
    await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
    await user.click(menu().getByRole("button", { name: /^Edit in tab/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This isn't a text file");
    expect(within(alert).getByRole("button", { name: "Open in default app" })).toBeInTheDocument();
  });
});

describe("double-click on a text file", () => {
  it("opens the default app while the setting is off", async () => {
    const { fake, user } = await start();
    await user.dblClick(row("notes.txt")!);
    expect(fake.callsOf("read_text_file")).toEqual([]);
    expect(tabBar().getAllByRole("tab")).toHaveLength(1);
  });

  it("opens an editor tab when Settings → Open text files in a tab is on", async () => {
    localStorage.setItem("openTextInTab", "true");
    const { user } = await start();
    await user.dblClick(row("notes.txt")!);
    expect(await screen.findByLabelText("Text of notes.txt")).toBeInTheDocument();
    // Other files still open in their default app.
    await user.click(tabBar().getAllByRole("tab")[0]);
    await user.click(row("Documents")!);
    await user.dblClick(await screen.findByTitle("Report.pdf"));
    expect(tabBar().getAllByRole("tab")).toHaveLength(2);
  });
});
