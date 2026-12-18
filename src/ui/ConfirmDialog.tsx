import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  /** Start on the confirm button. Use only for an action that can be undone. */
  focusConfirm?: boolean;
  /** Optional picture shown beside the title (e.g. the app's icon). */
  icon?: React.ReactNode;
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };
let show: ((p: Pending) => void) | null = null;

/** Ask the user to confirm something in a popup. Resolves true only when they confirm. */
export function confirmDialog(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => (show ? show({ ...opts, resolve }) : resolve(window.confirm(opts.message))));
}

/** Mounted once in the app; draws whichever confirmation is open. */
export function ConfirmHost() {
  const [pending, setPending] = useState<Pending | null>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const confirmBtn = useRef<HTMLButtonElement>(null);
  // Where focus was before the dialog opened, so a screen reader keeps its place after it closes.
  const before = useRef<HTMLElement | null>(null);

  useEffect(() => {
    show = (p) => {
      before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPending(p);
    };
    return () => {
      show = null;
    };
  }, []);

  // Start on Cancel, so a stray Enter never confirms something that cannot be undone.
  useEffect(() => {
    if (pending) (pending.focusConfirm ? confirmBtn : cancelBtn).current?.focus();
  }, [pending]);

  if (!pending) return null;
  const done = (ok: boolean) => {
    pending.resolve(ok);
    setPending(null);
    // The element may be gone (a deleted row); then focus stays on the page, as before.
    if (before.current?.isConnected) before.current.focus();
    before.current = null;
  };

  return (
    <div className="modal-backdrop center" onMouseDown={() => done(false)}>
      <div
        className="modal confirm"
        role="alertdialog"
        aria-label={pending.title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") done(false);
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Tab") {
            e.preventDefault();
            const btns = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("footer button")];
            const i = btns.indexOf(document.activeElement as HTMLButtonElement);
            btns[(i + 1) % btns.length]?.focus();
          }
        }}
      >
        <div className="confirm-head">
          {pending.icon ?? (pending.danger && <TriangleAlert size={28} className="confirm-warn" />)}
          <h3>{pending.title}</h3>
        </div>
        <p>{pending.message}</p>
        <footer>
          <button ref={cancelBtn} onClick={() => done(false)}>
            Cancel
          </button>
          <button ref={confirmBtn} className={pending.danger ? "danger" : "primary"} onClick={() => done(true)}>
            {pending.confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
