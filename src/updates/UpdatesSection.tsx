import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { checkedText } from "./updatePolicy";
import type { Updates } from "./useUpdates";

/** Settings → Updates (#2): automatic checks, Check now, and what the last check found. */
export function UpdatesSection({ u }: { u: Updates }) {
  // Read the clock once when the section opens: render must stay pure. Only the date part is used.
  const [now] = useState(() => Date.now());
  const busy = u.bar === "downloading";
  const newer = u.found && u.result === "update" ? u.found.version : null;
  const skipped = newer != null && newer === u.skipped;
  return (
    <section>
      <h4>Updates</h4>
      <label className="settings-check">
        <input type="checkbox" checked={u.auto} onChange={(e) => u.setAuto(e.target.checked)} />
        <span>
          Check for updates automatically
          <small>
            When the app starts, and once a day while it stays open. It asks GitHub for the newest version number:
            nothing about you or your files. Nothing is downloaded or installed until you select Install.
          </small>
        </span>
      </label>
      <div className="update-check" aria-live="polite">
        <button className="profile-add" onClick={u.checkNow} disabled={u.checking || busy}>
          <RefreshCw size={14} className={u.checking ? "spin" : undefined} aria-hidden />
          <span>Check now</span>
        </button>
        <div className="update-check-text">
          <span>
            You have <b>{u.current ?? "…"}</b>.{" "}
            <span className="update-muted">Last checked: {checkedText(u.lastCheck, now)}.</span>
          </span>
          {u.checking ? (
            <span className="update-muted">Checking GitHub for a new version…</span>
          ) : busy ? (
            <span className="update-muted">
              Downloading {newer}…{u.progress != null && ` ${u.progress}%`}
            </span>
          ) : u.result === "failed" ? (
            <span className="update-danger">{u.checkError}</span>
          ) : u.result === "none" ? (
            <span className="update-ok">You're up to date.</span>
          ) : newer && skipped ? (
            <span>
              <b>{newer} is available.</b>{" "}
              <span className="update-muted">You chose to skip it, so the footer doesn't show it.</span>
            </span>
          ) : newer ? (
            <span className="update-accent">
              <b>{newer} is available.</b>
            </span>
          ) : null}
        </div>
        {newer && !u.checking && !busy && (
          <>
            <button className="update-btn link" onClick={u.showNotes}>
              What's new
            </button>
            <button className="update-btn primary" onClick={u.install}>
              {skipped ? "Install anyway" : "Install and restart"}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
