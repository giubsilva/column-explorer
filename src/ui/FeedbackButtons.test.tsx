import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { fakeBackend, rustError } from "../test/fakeBackend";
import { FeedbackButtons } from "./FeedbackButtons";

describe("feedback buttons", () => {
  it("opens the page for each kind of feedback", async () => {
    const fake = fakeBackend();
    const user = userEvent.setup();
    render(<FeedbackButtons />);
    await user.click(screen.getByRole("button", { name: "Report a problem" }));
    await user.click(screen.getByRole("button", { name: "Suggest an idea" }));
    await user.click(screen.getByRole("button", { name: "Ask a question" }));
    await waitFor(() =>
      expect(fake.callsOf("open_feedback")).toEqual([{ kind: "bug" }, { kind: "idea" }, { kind: "question" }]),
    );
  });

  it("shows only the buttons asked for", () => {
    fakeBackend();
    render(<FeedbackButtons kinds={["bug"]} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Report a problem"]);
  });

  it("says why when the browser can't open", async () => {
    const fake = fakeBackend();
    fake.answers.set("open_feedback", () => rustError("Couldn't open the browser: no browser"));
    const user = userEvent.setup();
    render(<FeedbackButtons />);
    await user.click(screen.getByRole("button", { name: "Report a problem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't open the browser");
  });
});
