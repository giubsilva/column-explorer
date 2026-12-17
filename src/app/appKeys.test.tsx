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
    await user.click(tabBar().getByTitle("New terminal or profile"));
    await user.click(menu().getByRole("button", { name: /^Folder tab/ }));
    await waitFor(() => expect(homeTabs()).toHaveLength(2));
  });
});
