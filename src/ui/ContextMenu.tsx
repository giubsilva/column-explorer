import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronRight, type LucideIcon } from "lucide-react";
import { focusActiveList } from "../lib/focus";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  danger?: boolean;
  checked?: boolean;
  disabled?: boolean;
  /** Opens a submenu on hover instead of running an action. */
  children?: (MenuItem | null)[];
  action?: () => void;
}

/** Big buttons along the bottom of the menu (Cut, Copy, Paste, Rename, Delete). */
export interface QuickAction {
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  action: () => void;
}

interface Props {
  x: number;
  y: number;
  items: (MenuItem | null)[];
  quick?: QuickAction[];
  onClose: () => void;
}

/** A right-click menu with optional submenus; `null` entries draw a separator. */
export function ContextMenu(p: Props) {
  const ref = useRef<HTMLDivElement>(null);

  const { onClose } = p;
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  // When the menu closes, hand the keyboard back to the files, unless something else took it
  // (such as a rename box). Otherwise focus drops to the page and screen readers lose their place.
  useEffect(() => {
    const el = ref.current;
    return () => {
      const a = document.activeElement;
      if (!a || a === document.body || el?.contains(a)) focusActiveList();
    };
  }, []);

  return (
    <div ref={ref} onContextMenu={(e) => e.preventDefault()}>
      <MenuPanel x={p.x} y={p.y} items={p.items} quick={p.quick} onClose={p.onClose} autoFocus />
    </div>
  );
}

function MenuPanel(p: Props & { flipFrom?: number; autoFocus?: boolean; onBack?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: p.x, top: p.y });
  const [open, setOpen] = useState<{ index: number; x: number; y: number; byKey?: boolean } | null>(null);

  // The keyboard starts on the first item, so arrows and Enter work straight away.
  useEffect(() => {
    if (p.autoFocus)
      ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const buttons = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
  const openSub = (index: number, el: HTMLElement, byKey: boolean) => {
    const r = el.getBoundingClientRect();
    setOpen({ index, x: r.right - 2, y: r.top - 5, byKey });
  };

  /** Arrows move, → opens a submenu, ← or Esc goes back, a letter jumps to the item starting with it. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = buttons();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (i: number) => list[(i + list.length) % list.length]?.focus();
    const index = Number((document.activeElement as HTMLElement)?.dataset.index ?? -1);
    const item = index >= 0 ? p.items[index] : null;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        return move(at + 1);
      case "ArrowUp":
        e.preventDefault();
        return move(at < 0 ? -1 : at - 1);
      case "Home":
        e.preventDefault();
        return move(0);
      case "End":
        e.preventDefault();
        return move(-1);
      case "ArrowRight":
        if (item?.children) {
          e.preventDefault();
          openSub(index, document.activeElement as HTMLElement, true);
        }
        return;
      case "ArrowLeft":
      case "Escape":
        if (p.onBack) {
          e.preventDefault();
          e.stopPropagation();
          p.onBack();
        }
        return;
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
          const ch = e.key.toLowerCase();
          const n = list.length;
          for (let k = 1; k <= n; k++) {
            const b = list[(at + k) % n];
            const label = b.querySelector(".menu-label")?.textContent ?? b.textContent ?? "";
            if (label.trim().toLowerCase().startsWith(ch)) {
              e.preventDefault();
              return b.focus();
            }
          }
        }
    }
  };

  // Keep the menu on screen near the window edges, also when it grows after opening
  // (items that load later, such as Eject from Windows' menu) or the window is resized.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      let left = p.x;
      if (left + width > window.innerWidth - 4)
        left = p.flipFrom != null ? p.flipFrom - width : window.innerWidth - width - 4;
      const top = Math.max(4, Math.min(p.y, window.innerHeight - height - 4));
      setPos((old) => (old.left === Math.max(4, left) && old.top === top ? old : { left: Math.max(4, left), top }));
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(el);
    window.addEventListener("resize", place);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [p.x, p.y, p.flipFrom]);

  return (
    <>
      <div className="context-menu" ref={ref} style={pos} onKeyDown={onKeyDown}>
        {p.quick && p.quick.length > 0 && (
          <div className="quick-row">
            {p.quick.map((q) => (
              <button
                key={q.label}
                className={q.danger ? "danger" : ""}
                title={q.label}
                onClick={() => {
                  p.onClose();
                  q.action();
                }}
              >
                <q.icon className="quick-icon" size={18} strokeWidth={1.75} />
                <span>{q.label}</span>
              </button>
            ))}
          </div>
        )}
        {p.items.map((item, i) =>
          item ? (
            <button
              key={i}
              data-index={i}
              className={`${item.danger ? "danger" : ""} ${open?.index === i ? "open" : ""}`}
              disabled={item.disabled}
              onMouseEnter={(e) => {
                if (item.children) openSub(i, e.currentTarget, false);
                else setOpen(null);
              }}
              onClick={(e) => {
                if (item.children) {
                  // Enter or Space on a submenu item opens it with the keyboard on its first entry.
                  openSub(i, e.currentTarget, e.detail === 0);
                  return;
                }
                p.onClose();
                item.action?.();
              }}
            >
              <span className="menu-icon">{item.icon ? <item.icon size={16} strokeWidth={1.75} /> : null}</span>
              <span className="menu-label">{item.label}</span>
              {item.checked && <Check className="menu-check" size={14} />}
              {item.shortcut && <kbd>{item.shortcut}</kbd>}
              {item.children && <ChevronRight className="submenu-arrow" size={14} />}
            </button>
          ) : (
            <hr key={i} />
          ),
        )}
      </div>
      {open && p.items[open.index]?.children && (
        <MenuPanel
          x={open.x}
          y={open.y}
          flipFrom={pos.left + 2}
          items={p.items[open.index]!.children!}
          onClose={p.onClose}
          autoFocus={open.byKey}
          onBack={() => {
            const i = open.index;
            setOpen(null);
            ref.current?.querySelector<HTMLButtonElement>(`button[data-index="${i}"]`)?.focus();
          }}
        />
      )}
    </>
  );
}
