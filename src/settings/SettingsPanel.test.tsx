import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { startApp } from "../test/startApp";

describe("settings", () => {
  it("shows the versions and sends a problem report from About and feedback", async () => {
    const { fake, user } = await startApp();
    await user.click(screen.getByTitle("Settings and terminal profiles"));
    const settings = within(await screen.findByRole("dialog", { name: "Settings" }));
    expect(await settings.findByText("Column Explorer 0.4.0 · Windows 11 25H2 (build 26100.1)")).toBeInTheDocument();
    await user.click(settings.getByRole("button", { name: "Report a problem" }));
    await waitFor(() => expect(fake.callsOf("open_feedback")).toEqual([{ kind: "bug" }]));
  });
});
