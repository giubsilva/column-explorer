import { useEffect, useState } from "react";
import { LayoutGrid } from "lucide-react";
import { api } from "../lib/api";
import type { Entry } from "../lib/types";
import { FileIcon } from "../ui/FileIcon";
import { kindOf } from "../lib/format";
import { currentIconSize } from "../lib/sizes";

// ---- The app list, shown like a folder -------------------------------------------

let listCache: { at: number; list: Promise<Entry[]> } | null = null;

/** Installed apps as list entries. Kept for a minute so moving around stays instant. */
export function loadApps(fresh = false): Promise<Entry[]> {
  if (!fresh && listCache && Date.now() - listCache.at < 60_000) return listCache.list;
  const list = api.listApps().then((apps) =>
    apps.map<Entry>((a) => ({
      name: a.name,
      path: `app:${a.id}`,
      isDir: false,
      size: 0,
      modified: null,
      created: null,
      hidden: false,
      extension: null,
      sync: null,
      appId: a.id,
    })),
  );
  listCache = { at: Date.now(), list };
  list.catch(() => (listCache = null));
  return list;
}

// ---- Pictures from Windows (app icons, photo thumbnails), a few at a time, remembered ----

const pictures = new Map<string, string>();
/** Pictures that failed, and when: tried again after a while instead of never. */
const failed = new Map<string, number>();
const RETRY_AFTER = 30_000;
const waiting = new Map<string, ((url: string | null) => void)[]>();
const queue: { key: string; load: () => Promise<string>; tries: number }[] = [];
let running = 0;

function finish(key: string, url: string | null) {
  if (url) {
    if (pictures.size > 2000) pictures.clear();
    pictures.set(key, url);
    failed.delete(key);
  } else failed.set(key, Date.now());
  waiting.get(key)?.forEach((f) => f(url));
  waiting.delete(key);
}

function pump() {
  while (running < 4 && queue.length) {
    const job = queue.shift()!;
    running++;
    // The first then() turns a failed load into null, so this chain cannot fail.
    void job
      .load()
      .then(
        (url) => url,
        () => null,
      )
      .then((url) => {
        running--;
        // Cloud files (OneDrive, iCloud) sometimes aren't ready the first time while the
        // sync app fetches the thumbnail: try twice more, a little later, before giving up.
        if (!url && job.tries < 2) {
          const again = { ...job, tries: job.tries + 1 };
          setTimeout(() => (queue.push(again), pump()), 1500 * (job.tries + 1));
        } else finish(job.key, url);
        pump();
      });
  }
}

function picture(key: string, load: () => Promise<string>, done: (url: string | null) => void) {
  const hit = pictures.get(key);
  if (hit) return done(hit);
  const failedAt = failed.get(key);
  if (failedAt && Date.now() - failedAt < RETRY_AFTER) return done(null);
  const list = waiting.get(key);
  if (list) return void list.push(done);
  waiting.set(key, [done]);
  queue.push({ key, load, tries: 0 });
  pump();
}

/** A picture from Windows, loaded once `enabled` (e.g. once it scrolls into view). */
export function usePicture(key: string, load: () => Promise<string>, enabled = true) {
  // The answer is kept with its key, so a new key never shows the old picture, not even for one frame.
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  const url = got?.key === key ? got.url : (pictures.get(key) ?? null);
  useEffect(() => {
    if (!enabled || pictures.has(key)) return;
    let alive = true;
    picture(key, load, (u) => alive && setGot({ key, url: u }));
    return () => {
      alive = false;
    };
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return url;
}

/** True once the element has come near the visible part of the page. */
export function useNearView(ref: React.RefObject<HTMLElement | null>) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(
      (list) => {
        if (list.some((x) => x.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "400px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen]);
  return seen;
}

/** An installed app's own icon (falls back to a generic one while loading). */
export function AppIcon({ id, size = 16, fetch = 32 }: { id: string; size?: number; fetch?: number }) {
  const url = usePicture(`app:${id}@${fetch}`, () => api.appIcon(id, fetch));
  return url ? (
    <img className="app-icon" src={url} width={size} height={size} alt="" draggable={false} />
  ) : (
    <LayoutGrid className="app-icon" size={size} strokeWidth={1.6} />
  );
}

/** Files whose icon is their own (programs, shortcuts, icon files): fetched one by one. */
const OWN_ICON = new Set(["exe", "lnk", "ico", "url", "msc", "cpl", "scr", "appref-ms", "cur", "ani"]);

/**
 * The icon Windows uses for a file or folder (the one Explorer shows). Most files share
 * their type's icon, so it's fetched once per extension; folders, programs and shortcuts
 * can have their own. Our drawn icon shows until it arrives, or if Windows has none.
 */
export function SysIcon({
  path,
  ext,
  isDir,
  size = 16,
}: {
  path: string;
  ext: string | null;
  isDir: boolean;
  size?: number;
}) {
  const fetch = size <= 20 ? 32 : size <= 32 ? 48 : size <= 64 ? 96 : 256;
  const key = !isDir && ext && !OWN_ICON.has(ext) ? `icon:.${ext}@${fetch}` : `icon:${path}@${fetch}`;
  const url = usePicture(key, () => api.shellIcon(path, fetch));
  return url ? (
    <img className="sys-icon" src={url} width={size} height={size} alt="" draggable={false} />
  ) : (
    <FileIcon ext={ext} isDir={isDir} size={size} />
  );
}

/** A small photo/video thumbnail for a list row (cloud files included, like Explorer). */
function RowThumb({ entry }: { entry: Entry }) {
  const url = usePicture(`thumb:${entry.path}@${entry.modified ?? 0}`, () => api.thumbnail(entry.path, 96, false));
  return url ? (
    <img className="row-thumb" src={url} alt="" draggable={false} />
  ) : (
    <SysIcon path={entry.path} ext={entry.extension} isDir={false} size={currentIconSize()} />
  );
}

/**
 * The icon for any row: an app's own icon, a photo's thumbnail when icons are
 * Large or bigger, or the usual file/folder icon.
 */
export function EntryIcon({ entry }: { entry: Entry }) {
  if (entry.appId) return <AppIcon id={entry.appId} />;
  const kind = kindOf(entry.extension, entry.isDir);
  if ((kind === "image" || kind === "video") && currentIconSize() >= 24) return <RowThumb entry={entry} />;
  return <SysIcon path={entry.path} ext={entry.extension} isDir={entry.isDir} size={currentIconSize()} />;
}
