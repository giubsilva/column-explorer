/** Text and icon size choices, shared by the View menu and the keyboard shortcuts. */

export const TEXT_SIZES = [
  { label: "Small", px: 12 },
  { label: "Medium", px: 13 },
  { label: "Large", px: 15 },
  { label: "Extra large", px: 17 },
  { label: "Huge", px: 20 },
] as const;

export const ICON_SIZES = [
  { label: "Small", px: 16 },
  { label: "Medium", px: 20 },
  { label: "Large", px: 24 },
  { label: "Extra large", px: 32 },
  { label: "Huge", px: 40 },
] as const;

export const DEFAULT_TEXT = 13;
export const DEFAULT_ICON = 16;

/**
 * The next size up (+1) or down (-1) from the current one. `list` goes from small to large.
 * A size that is not in the list (an old or hand-edited setting) moves to the nearest size
 * in that direction, and a size beyond either end moves to that end (#32).
 */
export function stepSize(list: readonly { px: number }[], current: number, dir: 1 | -1): number {
  const sizes = list.map((s) => s.px);
  const next = dir > 0 ? sizes.find((px) => px > current) : [...sizes].reverse().find((px) => px < current);
  return next ?? (dir > 0 ? sizes[sizes.length - 1] : sizes[0]);
}

/** Put the sizes into CSS, where rows, icons and column widths read them. */
let iconPx = DEFAULT_ICON;
/** The current file icon size, in px. */
export const currentIconSize = () => iconPx;

export function applySizes(text: number, icon: number) {
  iconPx = icon;
  const s = document.documentElement.style;
  s.setProperty("--ui-font", `${text}px`);
  s.setProperty("--icon", `${icon}px`);
  s.setProperty("--text-scale", String(text / DEFAULT_TEXT));
}
