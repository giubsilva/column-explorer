// Small path helpers that understand Windows paths (C:\a\b, \\server\share\a)
// as well as Unix-style paths, without needing a round trip to Rust.

/** The installed-apps list, shown like a folder. */
export const APPS = "apps:";
export const isApps = (p: string | null | undefined) => !!p && p.toLowerCase() === APPS;

const isWin = (p: string) => /^[A-Za-z]:/.test(p) || p.startsWith("\\\\") || p.includes("\\");

export function sepOf(p: string) {
  return isWin(p) ? "\\" : "/";
}

/** Split into the root ("C:\", "\\server\share\", "/") and the remaining parts. */
function split(path: string): { root: string; parts: string[] } {
  const win = isWin(path);
  const p = win ? path.replace(/\//g, "\\") : path;
  const sep = win ? "\\" : "/";
  let root: string;
  let rest: string;
  if (win && p.startsWith("\\\\")) {
    const segs = p.slice(2).split("\\").filter(Boolean);
    root = `\\\\${segs.slice(0, 2).join("\\")}\\`;
    rest = segs.slice(2).join("\\");
  } else if (win) {
    root = `${p.slice(0, 2).toUpperCase()}\\`;
    rest = p.slice(2);
  } else {
    root = "/";
    rest = p;
  }
  return { root, parts: rest.split(sep).filter(Boolean) };
}

export function normalize(path: string): string {
  if (isApps(path)) return APPS;
  const { root, parts } = split(path.trim());
  return root + parts.join(sepOf(root));
}

/** Every folder from the root down to `path`, inclusive. */
export function ancestors(path: string): string[] {
  if (isApps(path)) return [APPS];
  const { root, parts } = split(path.trim());
  const sep = sepOf(root);
  const out = [root];
  for (let i = 0; i < parts.length; i++) out.push(root + parts.slice(0, i + 1).join(sep));
  return out;
}

/** The same text for every spelling of one path (Windows paths ignore case). */
export function pathKey(path: string): string {
  const n = normalize(path);
  return isWin(n) ? n.toLowerCase() : n;
}

export function samePath(a: string, b: string) {
  return pathKey(a) === pathKey(b);
}

/** Folders from `base` down to `path`. Falls back to the full chain if base isn't an ancestor. */
export function chainFrom(base: string, path: string): string[] {
  const all = ancestors(path);
  const i = all.findIndex((p) => samePath(p, base));
  return i >= 0 ? all.slice(i) : all;
}

export function parentOf(path: string): string | null {
  const all = ancestors(path);
  return all.length > 1 ? all[all.length - 2] : null;
}

export function baseName(path: string): string {
  if (isApps(path)) return "Apps";
  const { root, parts } = split(path);
  return parts.length ? parts[parts.length - 1] : root;
}
