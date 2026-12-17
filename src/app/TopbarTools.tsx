// The buttons at the right of the top tab row: search, tutorial, settings, shortcuts,
// hidden files and theme. Split out of App.tsx (step 5).
import { GraduationCap, Keyboard, Search, Settings } from "lucide-react";
import type { Theme } from "./useAppSettings";

interface Props {
  showHidden: boolean;
  theme: Theme;
  onSearch: () => void;
  onTutorial: () => void;
  onSettings: () => void;
  onShortcuts: () => void;
  onToggleHidden: () => void;
  onToggleTheme: () => void;
}

export function TopbarTools(p: Props) {
  return (
    <div className="topbar-tools">
      <button className="toggle icon" onClick={p.onSearch} title="Search files and folders (Ctrl+Shift+F)">
        <Search size={15} />
      </button>
      <button className="toggle icon" onClick={p.onTutorial} title="Tutorial: practice in a safe folder (Ctrl+Shift+H)">
        <GraduationCap size={15} />
      </button>
      <button className="toggle icon" onClick={p.onSettings} title="Settings and terminal profiles">
        <Settings size={15} />
      </button>
      <button className="toggle icon" onClick={p.onShortcuts} title="Keyboard shortcuts (Ctrl+K)">
        <Keyboard size={15} />
      </button>
      <button
        className={`toggle ${p.showHidden ? "on" : ""}`}
        onClick={p.onToggleHidden}
        title="Show hidden files (Ctrl+H)"
      >
        Hidden
      </button>
      <button className="toggle" onClick={p.onToggleTheme} title="Switch theme">
        {p.theme === "dark" ? "☾" : "☀"}
      </button>
    </div>
  );
}
