import { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard, Search } from "lucide-react";
import { SHORTCUTS, type Shortcut } from "./shortcuts";
import { fuzzyFilter, Highlight } from "../lib/fuzzy";
import { FeedbackButtons } from "../ui/FeedbackButtons";

/**
 * A searchable list of every shortcut, launcher style: type to narrow it down,
 * ↑ ↓ to pick, Enter to run it, Esc to close.
 */
export function ShortcutsPanel(p: { onClose: () => void; onRun: (s: Shortcut) => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () => fuzzyFilter(SHORTCUTS, query, (s) => `${s.label} ${s.group} ${s.keys.map((c) => c.join(" ")).join(" ")}`),
    [query],
  );

  useEffect(() => input.current?.focus(), []);
  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    list.current?.querySelector(".sc-row.on")?.scrollIntoView({ block: "nearest" });
  }, [at, rows]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = rows.length;
      if (n) setAt((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + n) % n);
    } else if (e.key === "PageDown" || e.key === "PageUp") {
      e.preventDefault();
      setAt((i) => Math.max(0, Math.min(rows.length - 1, i + (e.key === "PageDown" ? 8 : -8))));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const s = rows[at];
      if (s?.run) p.onRun(s);
    } else if (e.key === "Escape" || (e.ctrlKey && e.key.toLowerCase() === "k") || e.key === "F1") {
      e.preventDefault();
      p.onClose();
    }
  };

  let lastGroup = "";
  return (
    <div className="modal-backdrop" onMouseDown={p.onClose}>
      <div
        className="modal shortcuts"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
        role="dialog"
        aria-label="Keyboard shortcuts"
      >
        <div className="sc-search">
          <Search size={16} />
          <input
            ref={input}
            value={query}
            spellCheck={false}
            placeholder="Search shortcuts…  (Enter runs it)"
            onChange={(e) => setQuery(e.target.value)}
          />
          <Keyboard size={16} className="sc-kbd-icon" />
        </div>
        <div className="sc-list" ref={list}>
          {rows.length === 0 && <div className="sc-empty">No shortcut matches “{query}”.</div>}
          {rows.map((s, i) => {
            const header = !query && s.group !== lastGroup ? s.group : null;
            lastGroup = s.group;
            return (
              <div key={`${s.group}-${s.label}`}>
                {header && <h4>{header}</h4>}
                <div
                  className={`sc-row ${i === at ? "on" : ""} ${s.run ? "runnable" : ""}`}
                  onMouseMove={() => setAt(i)}
                  onClick={() => s.run && p.onRun(s)}
                >
                  <span className="sc-label">
                    <Highlight text={s.label} query={query} />
                    {query && <span className="sc-group">{s.group}</span>}
                  </span>
                  <span className="sc-keys">
                    {s.keys.map((combo, ci) => (
                      <span key={ci} className="sc-combo">
                        {ci > 0 && <span className="sc-or">or</span>}
                        {combo.map((key, ki) => (
                          <kbd key={ki}>{key}</kbd>
                        ))}
                      </span>
                    ))}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="sc-foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> pick
          </span>
          <span>
            <kbd>Enter</kbd> run
          </span>
          <span>
            <kbd>Esc</kbd> close
          </span>
          {/* Help lives here, so a problem report is one click away. Settings has all the feedback options. */}
          <FeedbackButtons kinds={["bug"]} />
        </div>
      </div>
    </div>
  );
}
