// Steps that editor tab screen tests share. Start the app with startApp() first.
import { screen } from "@testing-library/react";
import type { startApp } from "./startApp";
import { menu, row } from "./startApp";

export type User = Awaited<ReturnType<typeof startApp>>["user"];

/** Right-click a file in Home → Edit in tab. Returns the text box that stands in for CodeMirror. */
export async function editFile(user: User, name: string) {
  await user.pointer({ keys: "[MouseRight]", target: row(name)! });
  await user.click(menu().getByRole("button", { name: /^Edit in tab/ }));
  return screen.findByLabelText<HTMLTextAreaElement>(`Text of ${name}`);
}

/** Right-click notes.txt → Edit in tab. */
export const editNotes = (user: User) => editFile(user, "notes.txt");

/** Type at the end of the text. */
export async function typeInto(user: User, box: HTMLTextAreaElement, text: string) {
  await user.click(box);
  await user.keyboard(`{End}${text}`);
}
