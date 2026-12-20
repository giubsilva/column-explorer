import { useEffect, useRef } from "react";
import { api } from "../lib/api";
import type { UpdateInfo } from "../lib/types";
import { notesLines } from "./updatePolicy";

interface Props {
  notes: UpdateInfo;
  /** Show "Install and restart": the version is not installed yet. */
  canInstall: boolean;
  onInstall: () => void;
  onClose: () => void;
}

/** The release notes of one version. They are drawn as text only (no HTML from the notes). */
export function WhatsNewDialog({ notes, canInstall, onInstall, onClose }: Props) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => closeBtn.current?.focus(), []);
  const lines = notesLines(notes.notes);
  // List items next to each other go into one list.
  const blocks: ({ kind: "heading" | "text"; text: string } | { kind: "list"; items: string[] })[] = [];
  for (const l of lines) {
    const last = blocks[blocks.length - 1];
    if (l.kind !== "item") blocks.push({ kind: l.kind, text: l.text });
    else if (last?.kind === "list") last.items.push(l.text);
    else blocks.push({ kind: "list", items: [l.text] });
  }

  return (
    <div className="modal-backdrop center" onMouseDown={onClose}>
      <div
        className="modal whats-new"
        role="dialog"
        aria-labelledby="whats-new-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onClose();
        }}
      >
        <h3 id="whats-new-title">What's new in {notes.version}</h3>
        <div className="whats-new-body">
          {lines.length === 0 && <p>The notes for this version are on GitHub.</p>}
          {blocks.map((b, i) =>
            b.kind === "list" ? (
              <ul key={i}>
                {b.items.map((t, j) => (
                  <li key={j}>{t}</li>
                ))}
              </ul>
            ) : b.kind === "heading" ? (
              <h4 key={i}>{b.text}</h4>
            ) : (
              <p key={i}>{b.text}</p>
            ),
          )}
        </div>
        <p>
          <button className="update-btn link" onClick={() => void api.openReleaseNotes(notes.version).catch(() => {})}>
            Full notes on GitHub
          </button>
        </p>
        <footer>
          <button ref={closeBtn} onClick={onClose}>
            Close
          </button>
          {canInstall && (
            <button className="primary" onClick={onInstall}>
              Install and restart
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
