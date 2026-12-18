// Screen tests for the app-wide keys and the tab menu. Added before App.tsx is split (step 5),
// so the split can prove it changed nothing.
import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { pressKeys } from "./shortcuts";
import { HOME } from "../test/fakeBackend";
import { menu, startApp, tabBar } from "../test/startApp";

/** The tabs on screen. Each tab shows its folder's path as the tooltip. */
const homeTabs = () => tabBar().queryAllByTitle(HOME);

describe("app-wide keys", () => {
  it("opens a tab with Ctrl+T and closes it with Ctrl+W", async () => {
    const { user } = await startApp();
    expect(homeTabs()).toHaveLength(1);
    await user.keyboard("{Control>}t{/Control}");
    await waitFor(() => expect(homeTabs()).toHaveLength(2));
    await user.keyboard("{Control>}w{/Control}");
    await waitFor(() => expect(homeTabs()).toHaveLength(1));
  });

  it("shows the shortcuts list with Ctrl+K", async () => {
    const { user } = await startApp();
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
  });

  it("shows hidden files with Ctrl+H", async () => {
    const { fake, user } = await startApp();
    await user.keyboard("{Control>}h{/Control}");
    await waitFor(() => expect(fake.callsOf("list_dir").some((a) => a.showHidden === true)).toBe(true));
  });

  it("switches the theme with Ctrl+Shift+L", async () => {
    const { user } = await startApp();
    const before = document.documentElement.dataset.theme;
    await user.keyboard("{Control>}{Shift>}L{/Shift}{/Control}");
    await waitFor(() => expect(document.documentElement.dataset.theme).not.toBe(before));
  });

  it("makes the text bigger with Ctrl+= and normal again with Ctrl+0", async () => {
    await startApp();
    const font = () => document.documentElement.style.getPropertyValue("--ui-font");
    expect(font()).toBe("13px");
    // The handler reads both the key and its code, as a real keyboard sends them.
    act(() => pressKeys({ key: "=", code: "Equal", ctrl: true }));
    await waitFor(() => expect(font()).toBe("15px"));
    act(() => pressKeys({ key: "0", code: "Digit0", ctrl: true }));
    await waitFor(() => expect(font()).toBe("13px"));
  });

  it("moves the keyboard to the sidebar with F6", async () => {
    const { user } = await startApp();
    await user.keyboard("{F6}");
    await waitFor(() => expect(document.activeElement?.closest(".sidebar")).not.toBeNull());
  });

  it("renames the tab with Shift+F2", async () => {
    const { user } = await startApp();
    await user.keyboard("{Shift>}{F2}{/Shift}");
    // An empty box means "use the automatic name".
    const box = await screen.findByPlaceholderText("Automatic name");
    await user.type(box, "Work{Enter}");
    expect(await tabBar().findByText("Work")).toBeInTheDocument();
  });

  it("gives the tab rename box a name that screen readers say", async () => {
    const { user } = await startApp();
    await user.keyboard("{Shift>}{F2}{/Shift}");
    expect(await screen.findByRole("textbox", { name: "Tab name" })).toHaveFocus();
  });
});

describe("tab menu", () => {
  it("pins a tab", async () => {
    const { user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: homeTabs()[0] });
    await user.click(menu().getByRole("button", { name: /^Pin tab/ }));
    await waitFor(() => expect(homeTabs()).toHaveLength(0));
    // A pinned tab's tooltip says so on its second line.
    expect(tabBar().getByTitle(/Pinned$/)).toBeInTheDocument();
  });

  it("opens a new folder tab from the + menu", async () => {
    const { user } = await startApp();
    await user.click(screen.getByRole("button", { name: "New terminal or profile" }));
    await user.click(menu().getByRole("button", { name: /^Folder tab/ }));
    await waitFor(() => expect(homeTabs()).toHaveLength(2));
  });
});

describe("screen reader roles for tabs (#34)", () => {
  it("names each tab and marks the open one as selected", async () => {
    const { user } = await startApp();
    const [home] = tabBar().getAllByRole("tab");
    // The title is "…" until the folder's name is known.
    await waitFor(() => expect(home).toHaveAccessibleName("Sam"));
    expect(home).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "New tab" }));
    await waitFor(() => expect(tabBar().getAllByRole("tab")).toHaveLength(2));
    expect(
      tabBar()
        .getAllByRole("tab")
        .map((t) => t.getAttribute("aria-selected")),
    ).toEqual(["false", "true"]);
  });

  it("keeps a pinned tab's name, though it shows no title", async () => {
    const { user } = await startApp();
    await user.pointer({ keys: "[MouseRight]", target: homeTabs()[0] });
    await user.click(menu().getByRole("button", { name: /^Pin tab/ }));
    const pinned = await tabBar().findByRole("tab", { description: /Pinned$/ });
    await waitFor(() => expect(pinned).toHaveAccessibleName("Sam"));
  });

  it("hides the × button: screen readers cannot read inside a tab, and Ctrl+W closes it", async () => {
    await startApp();
    expect(screen.queryByRole("button", { name: /Close tab/ })).not.toBeInTheDocument();
    expect(screen.getByTitle("Close tab (Ctrl+W)")).toHaveAttribute("tabindex", "-1");
  });

  it("keeps the name box heard while renaming", async () => {
    const { user } = await startApp();
    await user.keyboard("{Shift>}{F2}{/Shift}");
    const box = await screen.findByPlaceholderText("Automatic name");
    expect(tabBar().queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("tablist", { name: "Tabs" })).toContainElement(box);
  });
});
