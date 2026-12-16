/**
 * Launcher-style fuzzy matching for type-to-filter.
 * Each space-separated word of the query must match the name, either as a run of
 * letters or as letters in order ("bdgt" finds "Budget 2026.xlsx").
 */

export interface Match {
  score: number;
  /** Indexes of the matched characters, for highlighting. */
  positions: number[];
}

const isBoundary = (name: string, i: number) => {
  if (i === 0) return true;
  const prev = name[i - 1];
  if (" -_.()[]".includes(prev)) return true;
  // camelCase / digits after letters
  const cur = name[i];
  return (prev === prev.toLowerCase() && cur !== cur.toLowerCase()) || (/\d/.test(cur) && !/\d/.test(prev));
};

function matchWord(name: string, lower: string, word: string, taken: Set<number>): Match | null {
  // 1. A run of letters: best kind of match, better still at the start of a word.
  let at = lower.indexOf(word);
  let bestRun = -1;
  while (at >= 0) {
    if (bestRun < 0 || (isBoundary(name, at) && !isBoundary(name, bestRun))) bestRun = at;
    if (isBoundary(name, at)) break;
    at = lower.indexOf(word, at + 1);
  }
  if (bestRun >= 0) {
    const positions = Array.from({ length: word.length }, (_, k) => bestRun + k);
    let score = 100 + word.length * 10 - bestRun;
    if (isBoundary(name, bestRun)) score += 40;
    if (bestRun === 0) score += 30;
    return { score, positions };
  }
  // 2. Letters in order, preferring the start of words and letters next to each other.
  const positions: number[] = [];
  let score = 0;
  let from = 0;
  for (const ch of word) {
    let found = -1;
    // Look ahead for this letter at a word start first.
    for (let i = from; i < lower.length; i++) {
      if (lower[i] === ch && !taken.has(i) && isBoundary(name, i)) {
        found = i;
        break;
      }
    }
    const next = lower.indexOf(ch, from);
    if (next >= 0 && (found < 0 || (positions.length && next === positions[positions.length - 1] + 1))) found = next;
    if (found < 0) return null;
    const prev = positions[positions.length - 1];
    if (prev !== undefined && found === prev + 1) score += 15;
    if (isBoundary(name, found)) score += 10;
    score -= Math.min(found - from, 10);
    positions.push(found);
    from = found + 1;
  }
  return { score, positions };
}

export function fuzzyMatch(name: string, query: string): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { score: 0, positions: [] };
  const lower = name.toLowerCase();
  const taken = new Set<number>();
  let score = 0;
  for (const w of words) {
    const m = matchWord(name, lower, w, taken);
    if (!m) return null;
    score += m.score;
    m.positions.forEach((p) => taken.add(p));
  }
  // Shorter names are a closer fit for the same letters.
  score -= name.length * 0.5;
  return { score, positions: [...taken].sort((a, b) => a - b) };
}

/** Keep the items that match, best match first (ties keep their original order). */
export function fuzzyFilter<T>(items: T[], query: string, key: (t: T) => string): T[] {
  if (!query.trim()) return items;
  return items
    .map((item, i) => ({ item, i, m: fuzzyMatch(key(item), query) }))
    .filter((x) => x.m)
    .sort((a, b) => b.m!.score - a.m!.score || a.i - b.i)
    .map((x) => x.item);
}

/** A name with the letters that matched the query drawn in bold. */
export function Highlight({ text, query }: { text: string; query?: string }) {
  if (!query?.trim()) return <>{text}</>;
  const m = fuzzyMatch(text, query);
  if (!m || !m.positions.length) return <>{text}</>;
  const set = new Set(m.positions);
  const parts: { s: string; hit: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const hit = set.has(i);
    const last = parts[parts.length - 1];
    if (last && last.hit === hit) last.s += text[i];
    else parts.push({ s: text[i], hit });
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
