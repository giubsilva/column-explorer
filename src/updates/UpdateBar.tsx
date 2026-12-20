import { CircleArrowUp, CircleCheck, LoaderCircle, TriangleAlert, X } from "lucide-react";
import type { Updates } from "./useUpdates";

/** The update notice at the bottom of the window (#2). Nothing when there is no notice. */
export function UpdateBar({ u }: { u: Updates }) {
  if (u.bar === "none") return null;
  const version = u.found?.version ?? "";
  return (
    <div className={`update-bar ${u.bar}`} role="status">
      {u.bar === "available" && (
        <>
          <CircleArrowUp size={18} className="update-icon" aria-hidden />
          <span className="update-text">
            <b>Column Explorer {version} is available.</b>
            {u.current && <span className="update-muted"> You have {u.current}.</span>}
          </span>
          <button className="update-btn link" onClick={u.showNotes}>
            What's new
          </button>
          <button className="update-btn primary" onClick={u.install}>
            Install and restart
          </button>
          <button className="update-btn" onClick={u.later}>
            Later
          </button>
          <button className="update-btn" onClick={u.skip}>
            Skip this version
          </button>
        </>
      )}
      {u.bar === "downloading" && (
        <>
          <LoaderCircle size={16} className="update-icon spin" aria-hidden />
          <span>
            Downloading {version}…{u.progress != null && ` ${u.progress}%`}
          </span>
          <progress className="update-progress" max={100} value={u.progress ?? undefined} aria-label="Download" />
          <span className="update-text update-muted">You can keep working.</span>
          <button className="update-btn" onClick={u.cancel}>
            Cancel
          </button>
        </>
      )}
      {u.bar === "error" && (
        <>
          <TriangleAlert size={18} className="update-icon danger" aria-hidden />
          <span className="update-text">
            <b>The update didn't install.</b>
            <span className="update-muted"> {u.error} Nothing was changed.</span>
          </span>
          <button className="update-btn primary" onClick={u.install}>
            Try again
          </button>
          <button className="update-btn" onClick={u.later}>
            Later
          </button>
        </>
      )}
      {u.bar === "updated" && (
        <>
          <CircleCheck size={18} className="update-icon ok" aria-hidden />
          <span className="update-text">
            <b>Updated to {u.current}.</b>
          </span>
          <button className="update-btn link" onClick={u.showNotes}>
            What's new
          </button>
          <button className="update-btn icon" onClick={u.dismiss} aria-label="Close" title="Close">
            <X size={14} />
          </button>
        </>
      )}
    </div>
  );
}
