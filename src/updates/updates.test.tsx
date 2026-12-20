// Screen tests for update notices (#2): the footer bar, Settings → Updates and What's new.
// The fake Rust side answers update_check; nothing goes to GitHub.
import { emit } from "@tauri-apps/api/event";
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { rustError } from "../test/fakeBackend";
import { startApp } from "../test/startApp";

const NEWER = { version: "0.6.0", notes: "### Added\n- **Update notices** in the app.\n- Settings → Updates." };

/** Starts the app with a newer version on GitHub, opens Settings and selects Check now. */
async function checkNow(found: typeof NEWER | null = NEWER) {
  const app = await startApp();
  app.fake.answers.set("update_check", () => found);
  await app.user.click(screen.getByTitle("Settings and terminal profiles"));
  await app.user.click(await screen.findByRole("button", { name: "Check now" }));
  return app;
}

const bar = () => within(screen.getByRole("status"));
const closeSettings = (user: Awaited<ReturnType<typeof startApp>>["user"]) => user.keyboard("{Escape}");

describe("update notices", () => {
  it("shows the bar when a check finds a newer version, and Later hides it", async () => {
    const { fake, user } = await checkNow();
    expect(await screen.findByText("0.6.0 is available.")).toBeInTheDocument();
    await closeSettings(user);
    expect(bar().getByText("Column Explorer 0.6.0 is available.")).toBeInTheDocument();
    expect(bar().getByText(/You have 0\.4\.0/)).toBeInTheDocument();
    await user.click(bar().getByRole("button", { name: "Later" }));
    expect(screen.queryByText("Column Explorer 0.6.0 is available.")).not.toBeInTheDocument();
    expect(localStorage.getItem("updateSkipped")).toBeNull();
    expect(fake.unknown).toEqual([]);
  });

  it("says so when this version is the newest", async () => {
    await checkNow(null);
    expect(await screen.findByText("You're up to date.")).toBeInTheDocument();
    expect(screen.queryByText(/is available/)).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("updateLastCheck")!)).toBeGreaterThan(0);
  });

  it("shows why a check failed", async () => {
    const app = await startApp();
    app.fake.answers.set("update_check", () => rustError("Couldn't reach GitHub. Check the internet connection."));
    await app.user.click(screen.getByTitle("Settings and terminal profiles"));
    await app.user.click(await screen.findByRole("button", { name: "Check now" }));
    expect(await screen.findByText("Couldn't reach GitHub. Check the internet connection.")).toBeInTheDocument();
    expect(localStorage.getItem("updateLastCheck")).toBeNull();
  });

  it("Skip this version hides the bar and keeps the version installable from Settings", async () => {
    const { user } = await checkNow();
    await screen.findByText("0.6.0 is available.");
    await closeSettings(user);
    await user.click(bar().getByRole("button", { name: "Skip this version" }));
    expect(JSON.parse(localStorage.getItem("updateSkipped")!)).toBe("0.6.0");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await user.click(screen.getByTitle("Settings and terminal profiles"));
    await user.click(await screen.findByRole("button", { name: "Check now" }));
    expect(await screen.findByText(/You chose to skip it/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install anyway" })).toBeInTheDocument();
    // A skipped version never brings the bar back.
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("turns automatic checks off and on", async () => {
    const { user } = await startApp();
    await user.click(screen.getByTitle("Settings and terminal profiles"));
    const box = await screen.findByRole("checkbox", { name: /Check for updates automatically/ });
    expect(box).toBeChecked();
    await user.click(box);
    expect(localStorage.getItem("updateChecks")).toBe("false");
  });

  it("shows the release notes as text in What's new", async () => {
    const { user } = await checkNow();
    await screen.findByText("0.6.0 is available.");
    await closeSettings(user);
    await user.click(bar().getByRole("button", { name: "What's new" }));
    const dialog = within(await screen.findByRole("dialog", { name: "What's new in 0.6.0" }));
    expect(dialog.getByRole("heading", { name: "Added" })).toBeInTheDocument();
    expect(dialog.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Update notices in the app.",
      "Settings → Updates.",
    ]);
    expect(dialog.getByRole("button", { name: "Install and restart" })).toBeInTheDocument();
  });

  it("asks before closing open terminals, and Cancel installs nothing", async () => {
    const { fake, user } = await checkNow();
    fake.answers.set("term_count", () => 2);
    await screen.findByText("0.6.0 is available.");
    await closeSettings(user);
    await user.click(bar().getByRole("button", { name: "Install and restart" }));
    const ask = within(await screen.findByRole("alertdialog", { name: "Close 2 open terminals to update?" }));
    await user.click(ask.getByRole("button", { name: "Cancel" }));
    expect(fake.callsOf("update_install")).toEqual([]);
    expect(bar().getByText("Column Explorer 0.6.0 is available.")).toBeInTheDocument();
  });

  it("downloads with progress, and shows the reason when the install fails", async () => {
    const { fake, user } = await checkNow();
    let fail: (reason: string) => void = () => {};
    fake.answers.set("update_install", () => new Promise((_, reject) => (fail = reject)));
    await screen.findByText("0.6.0 is available.");
    await closeSettings(user);
    await user.click(bar().getByRole("button", { name: "Install and restart" }));
    expect(await bar().findByText("Downloading 0.6.0… 0%")).toBeInTheDocument();
    await act(() => emit("update-progress", { downloaded: 42, total: 100 }));
    expect(await bar().findByText("Downloading 0.6.0… 42%")).toBeInTheDocument();
    // The notes are saved for the "Updated" note after the restart.
    expect(JSON.parse(localStorage.getItem("updateNotes")!)).toEqual(NEWER);
    act(() => fail("The download doesn't have a valid signature, so it wasn't installed."));
    expect(await bar().findByText("The update didn't install.")).toBeInTheDocument();
    expect(bar().getByText(/valid signature.*Nothing was changed/)).toBeInTheDocument();
    expect(fake.callsOf("update_install")).toHaveLength(1);
  });

  it("Cancel stops the download and offers the update again", async () => {
    const { fake, user } = await checkNow();
    let stop: (reason: string) => void = () => {};
    fake.answers.set("update_install", () => new Promise((_, reject) => (stop = reject)));
    fake.answers.set("update_cancel", () => stop("cancelled"));
    await screen.findByText("0.6.0 is available.");
    await closeSettings(user);
    await user.click(bar().getByRole("button", { name: "Install and restart" }));
    await user.click(await bar().findByRole("button", { name: "Cancel" }));
    expect(await bar().findByText("Column Explorer 0.6.0 is available.")).toBeInTheDocument();
    expect(fake.callsOf("update_cancel")).toHaveLength(1);
  });

  it("shows a one-time note at the first start of a new version", async () => {
    localStorage.setItem("lastRunVersion", JSON.stringify("0.3.0"));
    localStorage.setItem("updateNotes", JSON.stringify({ ...NEWER, version: "0.4.0" }));
    const { user } = await startApp();
    expect(await bar().findByText("Updated to 0.4.0.")).toBeInTheDocument();
    await user.click(bar().getByRole("button", { name: "What's new" }));
    const dialog = within(await screen.findByRole("dialog", { name: "What's new in 0.4.0" }));
    expect(dialog.queryByRole("button", { name: "Install and restart" })).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Close" }));
    await user.click(bar().getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem("lastRunVersion")!)).toBe("0.4.0"));
  });

  it("shows no note at the very first start", async () => {
    await startApp();
    await waitFor(() => expect(JSON.parse(localStorage.getItem("lastRunVersion")!)).toBe("0.4.0"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
