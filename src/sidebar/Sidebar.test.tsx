// Screen tests for the sidebar. Added before Sidebar.tsx is split (step 5).
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HOME } from "../test/fakeBackend";
import { DOCS, menu, row, startApp } from "../test/startApp";

const sidebar = () => within(screen.getByRole("navigation"));
/** A sidebar tree row, found by its tooltip (the path; drives add their free space). */
const treeRow = (title: string | RegExp) => sidebar().getByTitle(title);

describe("sidebar", () => {
  it("opens a folder in the tree and lists its folders", async () => {
    const { user } = await startApp();
    const home = treeRow(HOME);
    await user.click(within(home).getByRole("button", { name: "Expand" }));
    expect(await sidebar().findByTitle(DOCS)).toBeInTheDocument();
    // Files are not listed in the tree.
    expect(sidebar().queryByTitle(`${HOME}\\notes.txt`)).not.toBeInTheDocument();
  });

  it("shows a folder in the files when it is selected", async () => {
    const { user } = await startApp();
    await user.click(within(treeRow(HOME)).getByRole("button", { name: "Expand" }));
    await user.click(within(await sidebar().findByTitle(DOCS)).getByRole("button", { name: /Documents/ }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Path" })).toHaveValue(DOCS));
  });

  it("renames a drive from its right-click menu", async () => {
    const { fake, user } = await startApp();
    // The fake drive has no size, so its tooltip is just its path.
    await user.pointer({ keys: "[MouseRight]", target: treeRow("C:\\") });
    // Rename is a quick button at the top of a drive's menu.
    await user.click(menu().getByRole("button", { name: /^Rename/ }));
    const box = await sidebar().findByDisplayValue("Local Disk");
    await user.clear(box);
    await user.type(box, "System{Enter}");
    await waitFor(() => expect(fake.callsOf("set_drive_label")).toEqual([{ root: "C:\\", label: "System" }]));
  });

  it("shows a network drive's name, with its shared folder as the tooltip", async () => {
    const { fake, user } = await startApp();
    const drive = treeRow("\\\\nas\\photos");
    expect(within(drive).getByText(/Photos/)).toBeInTheDocument();
    // Rename sends the drive root: Rust keeps a network drive's name on this PC.
    await user.pointer({ keys: "[MouseRight]", target: drive });
    await user.click(menu().getByRole("button", { name: /^Rename/ }));
    // Windows' own menu could ask an offline server, so the sidebar never asks for it here.
    expect(fake.callsOf("shell_menu_items")).toEqual([]);
    const box = await sidebar().findByDisplayValue("Photos");
    await user.clear(box);
    await user.type(box, "Holidays{Enter}");
    await waitFor(() => expect(fake.callsOf("set_drive_label")).toEqual([{ root: "V:\\", label: "Holidays" }]));
  });

  it("makes a new folder from New → Folder", async () => {
    const { fake, user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: treeRow(HOME) });
    await user.click(menu().getByRole("button", { name: /^New/ }));
    await user.click(await screen.findByRole("button", { name: /^Folder/ }));
    await waitFor(() => expect(fake.callsOf("create_folder")).toEqual([{ parent: HOME, name: "New folder" }]));
  });

  it("shows a folder pinned from the files", async () => {
    const { user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: row("Documents")! });
    await user.click(menu().getByRole("button", { name: /^Pin to sidebar/ }));
    expect(await sidebar().findByText("Pinned")).toBeInTheDocument();
    expect(sidebar().getByTitle(DOCS)).toBeInTheDocument();
  });
});
