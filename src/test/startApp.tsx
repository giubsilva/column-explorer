// Starts the whole app for a screen test, on Home with a few made-up files.
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { fakeBackend, HOME } from "./fakeBackend";

export const DOCS = `${HOME}\\Documents`;
export const NOTES = `${HOME}\\notes.txt`;

/**
 * Renders the app and waits for the first folder. Each call loads fresh copies of the app's
 * modules, so state kept in a module (such as folder sorts) never leaks from one test to the next.
 * Use the returned `App` to render the app again in the same test (a restart).
 */
export async function startApp(more: string[] = []) {
  const fake = fakeBackend([`${DOCS}\\Budget 2026.xlsx`, `${DOCS}\\Report.pdf`, `${HOME}\\Pictures\\`, NOTES, ...more]);
  vi.resetModules();
  const { default: App } = await import("../app/App");
  const user = userEvent.setup();
  const view = render(<App />);
  await screen.findByTitle("Documents");
  return { fake, user, view, App };
}

/** A row in the column view. Rows show the full name as their tooltip. */
export const row = (name: string) => screen.queryByTitle(name);

/** The tabs. The new-tab buttons are not in this list: find them on the screen by name. */
export const tabBar = () => within(screen.getByRole("tablist", { name: "Tabs" }));

/** The open right-click menu. It has no ARIA menu role yet (#34), so it is found by its class. */
export const menu = () => within(document.querySelector<HTMLElement>(".context-menu")!);
