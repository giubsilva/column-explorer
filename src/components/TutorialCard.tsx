import { ChevronLeft, ChevronRight, GraduationCap, RotateCcw, X } from "lucide-react";

interface Step {
  title: string;
  text: string;
  keys?: string[][];
}

const STEPS: Step[] = [
  {
    title: "Welcome to the practice folder",
    text: "This tab shows a folder made just for the tutorial. Rename, move or delete anything in it: your own files are never touched. You can do everything here without the mouse.",
    keys: [["Alt", "N"]],
  },
  {
    title: "Move around",
    text: "Use ↑ and ↓ to pick an item. → opens a folder in the next column and ← goes back. Try opening Projects, then Harbour View Tower.",
    keys: [["↑"], ["↓"], ["→"], ["←"]],
  },
  {
    title: "Search by typing",
    text: 'Just start typing to filter the column you\'re in. Letters can be spread out: "mst" finds Maple Street. Press Enter to open the result, Esc to clear.',
    keys: [["m"], ["s"], ["t"], ["Enter"]],
  },
  {
    title: "Rename",
    text: 'Go back to the top folder, pick "Rename me.txt" and press F2. Type a new name and press Enter.',
    keys: [["F2"]],
  },
  {
    title: "New folder",
    text: "Press Ctrl+Shift+N to make a new folder, type its name and press Enter.",
    keys: [["Ctrl", "Shift", "N"]],
  },
  {
    title: "Move and copy",
    text: 'Pick "Move me.txt" and press Ctrl+X. Open the Archive folder and press Ctrl+V to drop it there. Ctrl+C copies instead of moving.',
    keys: [
      ["Ctrl", "X"],
      ["Ctrl", "V"],
    ],
  },
  {
    title: "Delete",
    text: 'Pick "Delete me.txt" and press Delete. In the practice folder things are removed for good. Everywhere else they go to the Recycle Bin.',
    keys: [["Delete"]],
  },
  {
    title: "The right-click menu, from the keyboard",
    text: "Press Shift+F10 (or the Menu key) to open the menu for the selected item. Use ↑ ↓ to move, → for submenus, Enter to choose and Esc to close.",
    keys: [["Shift", "F10"]],
  },
  {
    title: "Sidebar, tabs and split screen",
    text: "F6 moves between the sidebar and the file panes. Ctrl+T opens a tab, Ctrl+\\ splits the screen, and Ctrl+` opens a terminal below.",
    keys: [["F6"], ["Ctrl", "T"], ["Ctrl", "\\"]],
  },
  {
    title: "All shortcuts, any time",
    text: "Press Ctrl+K (or F1) to see every shortcut. Type to search the list and press Enter to run one. That's it, you're ready!",
    keys: [["Ctrl", "K"]],
  },
];

export const TUTORIAL_STEPS = STEPS.length;

interface Props {
  step: number;
  onStep: (step: number) => void;
  onReset: () => void;
  onClose: () => void;
}

/** A small guide in the corner while the practice folder is open. */
export function TutorialCard(p: Props) {
  const s = STEPS[p.step];
  const last = p.step === STEPS.length - 1;
  return (
    <aside className="tutorial-card" aria-live="polite">
      <header>
        <GraduationCap size={16} />
        <span>
          Tutorial {p.step + 1} / {STEPS.length}
        </span>
        <button className="tc-icon" title="Close the tutorial" onClick={p.onClose}>
          <X size={14} />
        </button>
      </header>
      <h3>{s.title}</h3>
      <p>{s.text}</p>
      {s.keys && (
        <div className="tc-keys">
          {s.keys.map((combo, i) => (
            <span key={i} className="sc-combo">
              {combo.map((k, j) => (
                <kbd key={j}>{k}</kbd>
              ))}
            </span>
          ))}
        </div>
      )}
      <div className="tc-progress">
        {STEPS.map((_, i) => (
          <span key={i} className={i <= p.step ? "on" : ""} />
        ))}
      </div>
      <footer>
        <button className="tc-reset" title="Put the practice folder back the way it started" onClick={p.onReset}>
          <RotateCcw size={13} /> Reset folder
        </button>
        <span className="tc-spacer" />
        <button disabled={p.step === 0} onClick={() => p.onStep(p.step - 1)} title="Previous (Alt+P)">
          <ChevronLeft size={14} /> Back
        </button>
        <button className="primary" onClick={() => (last ? p.onClose() : p.onStep(p.step + 1))} title="Next (Alt+N)">
          {last ? "Finish" : "Next"} {!last && <ChevronRight size={14} />}
        </button>
      </footer>
      <div className="tc-hint">
        <kbd>Alt</kbd>+<kbd>N</kbd> next · <kbd>Alt</kbd>+<kbd>P</kbd> back
      </div>
    </aside>
  );
}
