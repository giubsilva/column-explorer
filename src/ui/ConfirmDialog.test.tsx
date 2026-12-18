import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ConfirmHost, confirmDialog, type ConfirmOptions } from "./ConfirmDialog";

const OPTS: ConfirmOptions = { title: "Do it?", message: "Sam's thing changes.", confirmLabel: "Do it" };

/** Shows the host beside a button that has focus, then opens a dialog. */
async function open(opts: Partial<ConfirmOptions> = {}) {
  const user = userEvent.setup();
  render(
    <>
      <button>Before</button>
      <ConfirmHost />
    </>,
  );
  screen.getByRole("button", { name: "Before" }).focus();
  let answer!: Promise<boolean>;
  act(() => {
    answer = confirmDialog({ ...OPTS, ...opts });
  });
  await screen.findByRole("alertdialog", { name: "Do it?" });
  return { user, answer };
}

describe("confirm dialog", () => {
  it("starts on Cancel", async () => {
    await open();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("starts on the confirm button when asked", async () => {
    await open({ focusConfirm: true });
    expect(screen.getByRole("button", { name: "Do it" })).toHaveFocus();
  });

  it("answers yes when confirmed", async () => {
    const { user, answer } = await open();
    await user.click(screen.getByRole("button", { name: "Do it" }));
    await expect(answer).resolves.toBe(true);
  });

  it("answers no on Cancel and puts focus back where it was", async () => {
    const { user, answer } = await open();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(answer).resolves.toBe(false);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Before" })).toHaveFocus();
  });
});
