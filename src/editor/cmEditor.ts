// CodeMirror 6, set up for the editor tab (decision 0014). Only this file and cmLanguages.ts import CodeMirror:
// both are in the editor's own chunk, so start-up does not load them. Screen tests replace this file.
import { Compartment, EditorState } from "@codemirror/state";
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  type KeyBinding,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { loadLanguage } from "./cmLanguages";
import { detectIndent, type EditorLanguage } from "./editorLanguages";

export interface EditorOptions {
  parent: HTMLElement;
  text: string;
  language: EditorLanguage;
  readOnly: boolean;
  /** Name for screen readers. */
  label: string;
  onDirty: (dirty: boolean) => void;
  /** Line and column of the cursor, from 1. */
  onCursor: (line: number, col: number) => void;
  /** Ctrl+M changed what Tab does: true = Tab moves the keyboard out of the text, false = Tab indents. */
  onTabMovesFocus: (moves: boolean) => void;
}

export interface CodeEditor {
  /** The text now, and a function that marks exactly this text as saved (call it when the save succeeds). */
  snapshot: () => { text: string; saved: () => void };
  focus: () => void;
  /** Open the Find box (Ctrl+F also opens it). */
  find: () => void;
  destroy: () => void;
}

// Colours come from the app's theme (src/styles/editor.css), so light and dark both work.
// A rule for a tag also covers the tags made from it (t.keyword covers t.controlKeyword); a more exact rule wins.
const highlight = HighlightStyle.define([
  { tag: t.heading, color: "var(--syn-heading)", fontWeight: "600" },
  { tag: [t.strong], fontWeight: "600" },
  { tag: [t.emphasis], fontStyle: "italic" },
  { tag: [t.link, t.url], color: "var(--syn-link)" },
  { tag: [t.string, t.character, t.regexp, t.escape], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--syn-number)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--syn-key)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: "var(--syn-function)" },
  { tag: [t.typeName, t.className, t.namespace], color: "var(--syn-type)" },
  { tag: [t.tagName], color: "var(--syn-tag)" },
  { tag: [t.monospace, t.processingInstruction], color: "var(--syn-code)" },
  { tag: [t.comment, t.meta], color: "var(--muted)" },
  { tag: [t.keyword, t.self, t.list, t.quote], color: "var(--syn-keyword)" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", color: "var(--text)", backgroundColor: "var(--panel)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: '"Cascadia Mono", Consolas, monospace',
    fontSize: "var(--ui-font)",
    lineHeight: "1.55",
  },
  ".cm-content": { caretColor: "var(--text)", padding: "8px 0" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--text)" },
  ".cm-gutters": { backgroundColor: "var(--bg)", color: "var(--muted)", borderRight: "1px solid var(--border)" },
  ".cm-activeLine": { backgroundColor: "var(--editor-active-line)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--editor-active-line)", color: "var(--text)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--accent-soft) !important",
  },
  ".cm-searchMatch": { backgroundColor: "var(--editor-match)", outline: "1px solid var(--warn-line, #e0b84a)" },
  ".cm-panels": { backgroundColor: "var(--bg)", color: "var(--text)" },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-foldGutter .cm-gutterElement": { cursor: "pointer", padding: "0 4px" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--muted)" },
});

/**
 * Windows sends AltGr as Ctrl+Alt, and CodeMirror matches the typed character first. So a Ctrl+Alt+character key
 * would take a character that some keyboards type with AltGr: \ in German (AltGr+ß), [ and ] (AltGr+8, AltGr+9).
 * Arrow keys and other named keys stay.
 */
export const withoutAltGrKeys = (bindings: readonly KeyBinding[]) =>
  bindings.filter((b) => {
    const parts = (b.key ?? "").split(/-(?!$)/);
    const ctrl = parts.includes("Ctrl") || parts.includes("Mod");
    return !(ctrl && parts.includes("Alt") && [...parts[parts.length - 1]].length === 1);
  });

export function createEditor(o: EditorOptions): CodeEditor {
  // The language loads after the text shows (its own file, see cmLanguages.ts). Until then the text has no colours.
  const language = new Compartment();
  // Tab indents (#106). Ctrl+M switches Tab to move the keyboard out of the text, so no keyboard user is trapped.
  // Esc, then Tab, also leaves the text once (built into CodeMirror). Read-only text never takes Tab.
  let tabMoves = false;
  const toggleTabMoves = (v: EditorView) => {
    tabMoves = !tabMoves;
    v.setTabFocusMode(tabMoves);
    o.onTabMovesFocus(tabMoves);
    return true;
  };
  const view = new EditorView({
    parent: o.parent,
    state: EditorState.create({
      doc: o.text,
      extensions: [
        lineNumbers(),
        foldGutter(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        bracketMatching(),
        closeBrackets(),
        indentOnInput(),
        indentUnit.of(detectIndent(o.text)),
        search({ top: true }),
        keymap.of(
          withoutAltGrKeys([
            // Before defaultKeymap, which has its own Ctrl+M: this one also tells the status line.
            { key: "Ctrl-m", run: toggleTabMoves },
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            ...foldKeymap,
            indentWithTab,
          ]),
        ),
        syntaxHighlighting(highlight),
        language.of([]),
        EditorState.readOnly.of(o.readOnly),
        EditorView.contentAttributes.of({ "aria-label": o.label }),
        theme,
        EditorView.updateListener.of((u) => {
          if (u.docChanged) o.onDirty(!u.state.doc.eq(saved));
          if (u.docChanged || u.selectionSet) {
            const head = u.state.selection.main.head;
            const line = u.state.doc.lineAt(head);
            o.onCursor(line.number, head - line.from + 1);
          }
        }),
      ],
    }),
  });
  let saved = view.state.doc;
  let open = true;
  loadLanguage(o.language)
    .then((support) => {
      if (open && support) view.dispatch({ effects: language.reconfigure(support) });
    })
    // A language that fails to load leaves the text plain. Editing and saving still work.
    .catch(() => {});
  return {
    snapshot: () => {
      const doc = view.state.doc;
      return {
        text: doc.toString(),
        saved: () => {
          saved = doc;
          o.onDirty(!view.state.doc.eq(saved));
        },
      };
    },
    focus: () => view.focus(),
    find: () => {
      openSearchPanel(view);
    },
    destroy: () => {
      open = false;
      view.destroy();
    },
  };
}
