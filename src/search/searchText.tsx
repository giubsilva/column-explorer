// Search text helpers: the search terms, result scoring and the highlighted words.
// Split out of SearchPanel.tsx (step 5).
import type { SearchHit } from "../lib/types";

/** Results shown at once; more are counted but not drawn (narrow the search instead). */
export const SHOWN = 300;

export const extOf = (name: string) => {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : null;
};

/** Search terms as the search uses them: single words, and "quoted phrases" kept whole. */
export const termsOf = (query: string) =>
  query
    .toLowerCase()
    .split('"')
    .flatMap((part, i) =>
      i % 2 ? [part.trim().replace(/\s+/g, " ")].filter(Boolean) : part.split(/\s+/).filter(Boolean),
    );

/** Best first: exact name, then names starting with the search, then shorter paths. */
export function score(h: SearchHit, query: string) {
  const q = query.replace(/"/g, " ").replace(/\s+/g, " ").trim();
  const name = h.name.toLowerCase();
  const stem = name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : name;
  let s = 0;
  if (stem === q || name === q) s += 1000;
  else if (name.startsWith(q)) s += 500;
  else if (name.startsWith(q.split(/\s+/)[0] ?? "")) s += 200;
  if (h.line) s -= 300;
  return s - Math.min(h.name.length, 200) - h.path.length / 1000;
}

/** Marks every search word inside `text` (case ignored). */
export function Words({ text, query }: { text: string; query: string }) {
  const words = termsOf(query);
  if (!words.length) return <>{text}</>;
  const lower = text.toLowerCase();
  const on = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) on.fill(true, i, i + w.length);
  }
  const parts: { s: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.hit === on[i]) last.s += text[i];
    else parts.push({ s: text[i], hit: on[i] });
  }
  return (
    <>
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="match">
            {p.s}
          </mark>
        ) : (
          <span key={i}>{p.s}</span>
        ),
      )}
    </>
  );
}

export const ENGINE_LABEL: Record<string, string> = {
  index: "instant index",
  cache: "drive cache",
  "cache-updating": "drive cache (refreshing)",
  walk: "folder scan",
  "windows-search": "Windows Search (inside files)",
};

/** Can this folder be searched as a folder (a real drive or network path)? */
export const searchable = (p: string | null | undefined) =>
  !!p && (/^[a-z]:[\\/]/i.test(p) || p.startsWith("\\\\") || p.startsWith("/"));
