import type { ITheme } from "@xterm/xterm";

/** The app's own terminal look, matching the light and dark themes. */
const APP = {
  dark: { background: "#16181d", foreground: "#e6e8ee", cursor: "#4f86f7", selectionBackground: "#35507f" },
  light: { background: "#ffffff", foreground: "#1d2330", cursor: "#2363eb", selectionBackground: "#c9d8fb" },
};

const palette = (bg: string, fg: string, cursor: string, sel: string, c: string[]): ITheme => ({
  background: bg,
  foreground: fg,
  cursor,
  selectionBackground: sel,
  black: c[0], red: c[1], green: c[2], yellow: c[3], blue: c[4], magenta: c[5], cyan: c[6], white: c[7],
  brightBlack: c[8], brightRed: c[9], brightGreen: c[10], brightYellow: c[11],
  brightBlue: c[12], brightMagenta: c[13], brightCyan: c[14], brightWhite: c[15],
});

/** Colour schemes a terminal or profile can use. "" follows the app theme. */
export const SCHEMES: { id: string; label: string; theme: ITheme | null }[] = [
  { id: "", label: "Match app theme", theme: null },
  {
    id: "campbell", label: "Campbell",
    theme: palette("#0c0c0c", "#cccccc", "#ffffff", "#3a4a6a", [
      "#0c0c0c", "#c50f1f", "#13a10e", "#c19c00", "#0037da", "#881798", "#3a96dd", "#cccccc",
      "#767676", "#e74856", "#16c60c", "#f9f1a5", "#3b78ff", "#b4009e", "#61d6d6", "#f2f2f2",
    ]),
  },
  {
    id: "one-half-dark", label: "One Half Dark",
    theme: palette("#282c34", "#dcdfe4", "#a3b3cc", "#474e5d", [
      "#282c34", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#dcdfe4",
      "#5a6374", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#dcdfe4",
    ]),
  },
  {
    id: "one-half-light", label: "One Half Light",
    theme: palette("#fafafa", "#383a42", "#4f525d", "#d7dbe3", [
      "#383a42", "#e45649", "#50a14f", "#c18401", "#0184bc", "#a626a4", "#0997b3", "#fafafa",
      "#4f525d", "#df6c75", "#98c379", "#e4c07a", "#61afef", "#c577dd", "#56b5c1", "#ffffff",
    ]),
  },
  {
    id: "solarized-dark", label: "Solarized Dark",
    theme: palette("#002b36", "#839496", "#93a1a1", "#0f4a5a", [
      "#002b36", "#dc322f", "#859900", "#b58900", "#268bd2", "#d33682", "#2aa198", "#eee8d5",
      "#073642", "#cb4b16", "#586e75", "#657b83", "#839496", "#6c71c4", "#93a1a1", "#fdf6e3",
    ]),
  },
  {
    id: "tango-dark", label: "Tango Dark",
    theme: palette("#000000", "#d3d7cf", "#ffffff", "#3a3f4a", [
      "#000000", "#cc0000", "#4e9a06", "#c4a000", "#3465a4", "#75507b", "#06989a", "#d3d7cf",
      "#555753", "#ef2929", "#8ae234", "#fce94f", "#729fcf", "#ad7fa8", "#34e2e2", "#eeeeec",
    ]),
  },
];

export function schemeTheme(id: string | undefined, appTheme: "light" | "dark"): ITheme {
  return SCHEMES.find((s) => s.id === id)?.theme ?? APP[appTheme];
}
