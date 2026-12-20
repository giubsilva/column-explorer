import { useState } from "react";
import type { ViewMode } from "../lib/types";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpNarrowWide,
  ChevronDown,
  Columns3,
  List,
  RotateCw,
  Rows2,
  SquareTerminal,
  X,
} from "lucide-react";
import { isApps } from "../lib/paths";

interface Props {
  location: string;
  canBack: boolean;
  canForward: boolean;
  canUp: boolean;
  filter: string;
  view: ViewMode;
  canClose: boolean;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
  onFilter: (text: string) => void;
  onFilterKey: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onViewMenu: (e: React.MouseEvent) => void;
  onSortMenu: (e: React.MouseEvent) => void;
  sortAsc: boolean;
  onSplit: () => void;
  onTerminalMenu: (e: React.MouseEvent) => void;
  onClose: () => void;
}

export function Toolbar(p: Props) {
  // The path box is editable; it resets to the real location whenever that changes.
  const shown = isApps(p.location) ? "Apps" : p.location;
  const [draft, setDraft] = useState(shown);
  // Reset during render (not in an effect), so the old path is never drawn for the new location.
  const [draftFor, setDraftFor] = useState(shown);
  if (draftFor !== shown) {
    setDraftFor(shown);
    setDraft(shown);
  }

  return (
    <header className="toolbar">
      <div className="nav-buttons">
        <button onClick={p.onBack} disabled={!p.canBack} title="Back (Alt+Left)">
          <ArrowLeft size={16} strokeWidth={1.9} />
        </button>
        <button onClick={p.onForward} disabled={!p.canForward} title="Forward (Alt+Right)">
          <ArrowRight size={16} strokeWidth={1.9} />
        </button>
        <button onClick={p.onUp} disabled={!p.canUp} title="Up (Alt+Up)">
          <ArrowUp size={16} strokeWidth={1.9} />
        </button>
        <button onClick={p.onRefresh} title="Refresh (F5)">
          <RotateCw size={16} strokeWidth={1.9} />
        </button>
      </div>
      <form
        className="path-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) p.onNavigate(draft.trim());
        }}
      >
        <input
          className="path-input"
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setDraft(shown)}
          aria-label="Path"
        />
      </form>
      <input
        className="filter-input"
        placeholder="Type to filter…"
        value={p.filter}
        spellCheck={false}
        onChange={(e) => p.onFilter(e.target.value)}
        onKeyDown={p.onFilterKey}
        aria-label="Filter"
      />
      <button className="tool-btn" onClick={p.onSortMenu} title="Sort">
        {p.sortAsc ? (
          <ArrowUpNarrowWide size={16} strokeWidth={1.9} />
        ) : (
          <ArrowDownWideNarrow size={16} strokeWidth={1.9} />
        )}
        Sort
        <ChevronDown size={14} />
      </button>
      <button className="tool-btn" onClick={p.onViewMenu} title="Change view">
        {p.view === "columns" ? <Columns3 size={16} strokeWidth={1.9} /> : <List size={16} strokeWidth={1.9} />}
        View
        <ChevronDown size={14} />
      </button>
      <button className="tool-btn icon" onClick={p.onSplit} title="Split screen (top and bottom)">
        <Rows2 size={16} strokeWidth={1.9} />
      </button>
      <button className="tool-btn icon mono" onClick={p.onTerminalMenu} title="Open a terminal here">
        <SquareTerminal size={16} strokeWidth={1.9} />
      </button>
      {p.canClose && (
        <button className="tool-btn icon" onClick={p.onClose} title="Close this pane">
          <X size={16} strokeWidth={1.9} />
        </button>
      )}
    </header>
  );
}
