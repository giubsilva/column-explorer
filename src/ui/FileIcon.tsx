import { kindOf, type Kind } from "../lib/format";

const COLORS: Record<Kind, string> = {
  folder: "var(--folder)",
  image: "#d9488f",
  video: "#8b5cf6",
  audio: "#f59e0b",
  text: "#64748b",
  archive: "#a16207",
  pdf: "#dc2626",
  office: "#2563eb",
  app: "#0ea5e9",
  file: "#94a3b8",
};

/** Simple original glyphs: a folder shape or a page with a coloured corner. */
export function FileIcon({ ext, isDir, size = 16 }: { ext: string | null; isDir: boolean; size?: number }) {
  const kind = kindOf(ext, isDir);
  const color = COLORS[kind];
  if (kind === "folder") {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
        <path
          d="M1.5 3.5a1 1 0 0 1 1-1h3.6l1.4 1.5h6a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z"
          fill={color}
        />
        <path d="M1.5 6h13v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill={color} opacity="0.8" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
      <path d="M3.5 1.5h6l3 3v10h-9z" fill="var(--page)" stroke="var(--page-line)" />
      <path d="M9.5 1.5v3h3" fill="none" stroke="var(--page-line)" />
      <rect x="5" y="9" width="6" height="3.5" rx="0.8" fill={color} />
    </svg>
  );
}

/** Sidebar glyphs for places that aren't plain folders. */
export function PlaceIcon({ kind }: { kind: "folder" | "cloud" | "drive" | "network" | "removable" | "linux" }) {
  switch (kind) {
    case "cloud":
      return (
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
          <path d="M4.5 12.5a3 3 0 0 1-.4-5.97A4 4 0 0 1 11.8 5.6a3.2 3.2 0 0 1 .2 6.9z" fill="var(--cloud)" />
        </svg>
      );
    case "drive":
    case "removable":
      return (
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
          <rect x="1.5" y="4.5" width="13" height="7" rx="1.5" fill="var(--drive)" />
          <rect x="3.5" y="9" width="5" height="1" rx="0.5" fill="var(--panel)" />
          <circle cx="12" cy="9.5" r="0.9" fill={kind === "drive" ? "#22c55e" : "#f59e0b"} />
        </svg>
      );
    case "network":
      return (
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
          <rect x="1.5" y="2.5" width="13" height="7" rx="1.5" fill="var(--drive)" />
          <path d="M8 9.5v3M3 13.5h10" stroke="var(--drive)" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case "linux":
      return (
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
          <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="var(--drive)" />
          <path
            d="M4.5 6l2 2-2 2M8 10.5h3.5"
            stroke="var(--panel)"
            strokeWidth="1.3"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return <FileIcon ext={null} isDir />;
  }
}

/** Small status mark for files in synced folders. */
export function SyncBadge({ state }: { state: "cloud" | "pinned" | "local" }) {
  const title =
    state === "cloud"
      ? "Online-only: downloads when you open it"
      : state === "pinned"
        ? "Always kept on this device"
        : "Available on this device";
  return (
    <span className={`sync-badge sync-${state}`} title={title}>
      {state === "cloud" ? (
        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden>
          <path
            d="M4.5 12.5a3 3 0 0 1-.4-5.97A4 4 0 0 1 11.8 5.6a3.2 3.2 0 0 1 .2 6.9z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
          />
        </svg>
      ) : state === "pinned" ? (
        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden>
          <circle cx="8" cy="8" r="6.5" fill="currentColor" />
          <path
            d="M5 8.2l2 2 4-4.2"
            stroke="#fff"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden>
          <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path
            d="M5.2 8.2l1.9 1.9 3.8-4"
            stroke="currentColor"
            strokeWidth="1.3"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}
