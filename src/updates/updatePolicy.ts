// Update notices (#2): when to check, and how to show the release notes.
// Pure functions, so the rules are easy to test. Decision 0012.

export const DAY = 24 * 60 * 60 * 1000;

/** True when an automatic check is due: checks are on and the last one is a day old or more. */
export function checkDue(on: boolean, lastCheck: number | null, now: number): boolean {
  // A clock that moved back counts as due, so checks never stop.
  return on && (lastCheck == null || now - lastCheck >= DAY || now < lastCheck);
}

/** True at the first start of a new version. The first start ever (nothing saved) is not one. */
export function justUpdated(lastRun: string | null, current: string): boolean {
  return lastRun != null && lastRun !== current;
}

/** "Last checked" text for Settings: "never", "today at 10:42" or a date. */
export function checkedText(lastCheck: number | null, now: number): string {
  if (lastCheck == null) return "never";
  const then = new Date(lastCheck);
  if (then.toDateString() === new Date(now).toDateString()) {
    return `today at ${then.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  }
  return then.toLocaleDateString();
}

export type NotesLine = { kind: "heading" | "item" | "text"; text: string };

/**
 * The release notes (Markdown from the changelog) as plain lines to draw as text.
 * Only headings and list items are kept as such; no HTML is ever made from the notes.
 */
export function notesLines(notes: string): NotesLine[] {
  const out: NotesLine[] = [];
  for (const raw of notes.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const plain = (s: string) => s.replace(/\*\*|__|`/g, "").trim();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const item = /^[-*+]\s+(.*)$/.exec(line);
    if (heading) out.push({ kind: "heading", text: plain(heading[1]) });
    else if (item) out.push({ kind: "item", text: plain(item[1]) });
    else out.push({ kind: "text", text: plain(line) });
  }
  return out;
}
