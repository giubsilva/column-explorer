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

/** The next size up (+1) or down (-1) from the current one. */
export function stepSize(list: readonly { px: number }[], current: number, dir: 1 | -1): number {
  const i = list.findIndex((s) => s.px === current);
  const at = i < 0 ? list.findIndex((s) => s.px > current) - (dir > 0 ? 1 : 0) : i;
  return list[Math.max(0, Math.min(list.length - 1, at + dir))].px;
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
