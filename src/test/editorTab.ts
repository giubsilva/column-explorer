// Steps that editor tab screen tests share. Start the app with startApp() first.
import { screen } from "@testing-library/react";
import type { startApp } from "./startApp";
import { menu, row } from "./startApp";

export type User = Awaited<ReturnType<typeof startApp>>["user"];

/** Right-click notes.txt → Edit in tab. Returns the text box that stands in for CodeMirror. */
export async function editNotes(user: User) {
  await user.pointer({ keys: "[MouseRight]", target: row("notes.txt")! });
  await user.click(menu().getByRole("button", { name: /^Edit in tab/ }));
  return screen.findByLabelText<HTMLTextAreaElement>("Text of notes.txt");
}

/** Type at the end of the text. */
export async function typeInto(user: User, box: HTMLTextAreaElement, text: string) {
  await user.click(box);
  await user.keyboard(`{End}${text}`);
}
