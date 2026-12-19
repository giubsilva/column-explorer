import { useEffect, useRef } from "react";
import { Grid3x3, X } from "lucide-react";
import type { Entry } from "../lib/types";
import { api } from "../lib/api";
import { usePicture, useNearView } from "./apps";
import { FileIcon, SyncBadge } from "../ui/FileIcon";

export const GALLERY_MIN = 80;
export const GALLERY_MAX = 360;

interface Props {
  /** The photos and videos of the folder, in list order. */
  items: Entry[];
  selected: string | null;
  size: number;
  onSize: (px: number) => void;
  onPick: (entry: Entry) => void;
  onOpen: (entry: Entry) => void;
  onClose: () => void;
}

/** Ask Windows for a thumbnail a bit larger than the tile, in a few fixed sizes so they cache well. */
const bucket = (px: number) => {
  const want = px * (window.devicePixelRatio || 1);
  return want <= 128 ? 128 : want <= 256 ? 256 : 512;
};

function Tile(p: { entry: Entry; size: number; on: boolean; onPick: () => void; onOpen: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearView(ref);
  const fetch = bucket(p.size);
  const url = usePicture(
    `thumb:${p.entry.path}@${p.entry.modified ?? 0}@${fetch}`,
    () => api.thumbnail(p.entry.path, fetch, false),
    near,
  );
  return (
    <div
      ref={ref}
      // The keyboard stays on the file list, so this is a plain list, not a listbox (#68).
      // The visible name below is the item's name.
      role="listitem"
      aria-current={p.on || undefined}
      className={`tile ${p.on ? "on" : ""}`}
      style={{ width: p.size }}
      title={p.entry.name}
      onClick={p.onPick}
      onDoubleClick={p.onOpen}
    >
      <div className="tile-img" style={{ height: p.size }}>
        {url ? (
          <img src={url} alt="" draggable={false} />
        ) : (
          <FileIcon ext={p.entry.extension} isDir={false} size={Math.min(48, p.size / 3)} />
        )}
      </div>
      <div className="tile-name">
        {p.entry.sync && <SyncBadge state={p.entry.sync} />}
        <span>{p.entry.name}</span>
      </div>
    </div>
  );
}

/** "See all": every photo and video in the folder as a grid of thumbnails. */
export function Gallery(p: Props) {
  const grid = useRef<HTMLDivElement>(null);

  // Keep the picked photo in view as you move with the keyboard.
  useEffect(() => {
    grid.current?.querySelector(".tile.on")?.scrollIntoView({ block: "nearest" });
  }, [p.selected]);

  return (
    <aside
      className="gallery"
      onWheel={(e) => {
        // Ctrl + wheel resizes the thumbnails here (instead of the list icons).
        if (!e.ctrlKey) return;
        e.stopPropagation();
        p.onSize(Math.max(GALLERY_MIN, Math.min(GALLERY_MAX, p.size + (e.deltaY < 0 ? 20 : -20))));
      }}
    >
      <header className="gallery-bar">
        <Grid3x3 size={15} />
        <span className="gallery-title">
          {p.items.length} photo{p.items.length === 1 ? "" : "s"} and video{p.items.length === 1 ? "" : "s"}
        </span>
        <label className="gallery-size" title="Thumbnail size (Ctrl + mouse wheel)">
          <span>Size</span>
          <input
            type="range"
            min={GALLERY_MIN}
            max={GALLERY_MAX}
            step={10}
            value={p.size}
            onChange={(e) => p.onSize(Number(e.target.value))}
          />
        </label>
        <button className="gallery-close" onClick={p.onClose} title="Back to the single preview (Ctrl+G)">
          <X size={14} /> Close
        </button>
      </header>
      <div className="gallery-grid" ref={grid} role="list" aria-label="Photos and videos">
        {p.items.map((e) => (
          <Tile
            key={e.path}
            entry={e}
            size={p.size}
            on={e.path === p.selected}
            onPick={() => p.onPick(e)}
            onOpen={() => p.onOpen(e)}
          />
        ))}
      </div>
    </aside>
  );
}
