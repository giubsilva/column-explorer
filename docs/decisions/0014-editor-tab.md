# 0014. Editor tab: how files open and save

Status: accepted
Date: 2026-12-20
Issue: #4

## Context
The editor tab opens .txt, .md, .json and .log files and saves them with Ctrl+S.
It is the first feature that writes into user files. The app must never lose user files.
The main JavaScript is 375.7 kB at start, and the budget is 400 kB (`docs/architecture.md`).

## Options
### Editor in the UI
#### A. CodeMirror 6 (MIT), loaded only when the first editor tab opens
- Pros: line numbers, find, undo, colours for JSON and Markdown. Fast with large files. Its own file, so start-up does not change.
- Cons: a new dependency to keep up to date. About 400 kB in a separate file (measured, see Effects).

#### B. Monaco (the VS Code editor)
- Pros: the most features.
- Cons: several MB and web workers. Too large for this app.

#### C. A plain text box
- Pros: no dependency.
- Cons: no line numbers or find. Slow with large files.

### Save
#### A. Write the file in place
- Cons: a crash or a full disk during the write leaves half a file.

#### B. Write a temporary file in the same folder, then replace the file in one step (`ReplaceFileW`)
- Pros: the old file stays whole until the new one is on the disk. Windows keeps the file's attributes, permissions, creation time and alternate data streams.
- Cons: a short-lived temporary file in the folder. Its name starts with a dot, so file lists hide it.

## Decision
- Editor: option A, CodeMirror 6, loaded with a dynamic `import()`.
- Save: option B, in `src-tauri/src/editor.rs`.
- Before a save, compare the file's size and change time with the values from the open or the last save.
  If another program changed or deleted the file, the save stops. The user chooses to replace or to cancel.
- Save only files that the editor opened in this session (`OpenedFiles`). The UI cannot write to other paths.
- Keep the encoding: UTF-8, UTF-8 with BOM, UTF-16 LE or BE (with BOM). Text in an old Windows code page opens read-only.
- Keep the line ending: CRLF or LF, the one that most lines use. A file with both gets that one on every line at save.
- These files open read-only: over 5 MB, the Windows read-only attribute, an old code page, or bytes that are not valid.
- Files over 50 MB, and files with NUL characters, do not open. The user can open them in their default app.
- An online-only cloud file opens only after the user agrees to download it.
- Restore editor tabs at start by path. Never store file text in app storage.
- While a file is open, watch its folder (`watch_folders`). When the folder changes, compare the file's size and change time.
  A changed or deleted file shows a bar: Reload, or Keep my version. Keep my version takes the new size and time as known,
  so the next save does not ask again. A later change shows the bar again.
- Unsaved text is never lost when the app closes (`src-tauri/src/unsaved.rs`). Each window tells Rust when it has unsaved text.
  The close button, Quit in the tray and Install and restart wait for the save question in that window.
  With "Keep ready in the background" on, the close button only hides the window, so it does not ask.
- Double-click keeps opening the default app. The setting "Open text files in a tab" changes that. It is off by default.

## Effects
- Start-up does not change: CodeMirror is not in the main JavaScript. The main JavaScript is 381.2 kB (budget 400 kB).
- The editor file is 398 kB (129 kB compressed). It loads when the first editor tab opens.
- Markdown uses `markdownLanguage`, not `markdown()`. `markdown()` adds HTML, CSS and JavaScript colouring for code blocks, which made the editor file 558 kB.
  #106 replaced this point: see "Update: code files (#106)".
- The installer gets about 0.1–0.2 MB larger.
- Limits: Install and restart asks only in the window that installs; other windows from "Open in new window" are not asked.
  Windows shutdown and sign-out do not wait for the save question.
- Tests: `src-tauri/src/data_safety_tests/editor.rs` and `src/editor/EditorPane.test.tsx`.

## Update: code files (#106)

Date: 2026-12-21

- Code files get colours: JavaScript, TypeScript, Python, Rust, C, C++, C#, Java, Go, HTML, CSS, XML, YAML, TOML, INI, PowerShell, SQL.
  `src/editor/editorLanguages.ts` maps file extensions to languages.
- Each language is a separate file, loaded with `import()` when a file of that type opens (`src/editor/cmLanguages.ts`).
  Until it loads, the text shows without colours. If it does not load, the text stays plain and editing still works.
- Markdown now uses `markdown()` with colours for code blocks, loaded the same way. It is not in the editor file.
- C#, TOML, INI and PowerShell use the stream parsers in `@codemirror/legacy-modes`. The others use Lezer grammars.
- All new packages are MIT, from the CodeMirror project. Nothing loads from the network.
- Each syntax colour has a contrast of 4.5:1 or more on the editor background, in light and dark themes.
- Double-click does not change: code files open in their default app. Use **Edit in tab**.

Effects (measured with `npm run build`):
- The main JavaScript does not change: 382.0 kB (budget 400 kB).
- The editor file is smaller: 349.9 kB (113.5 kB compressed), was 399.2 kB. Markdown moved out of it.
- A language file is 1–104 kB, plus one shared parser file of 27 kB.
- A Markdown file loads about 220 kB more, because Markdown includes HTML, CSS and JavaScript for code blocks.
- Tests: `src/editor/cmLanguages.test.ts` loads each language. `src/editor/editorLanguages.test.ts` checks the extensions.

Code editing (#106, part 2):
- Tab indents and Shift+Tab outdents. Before, Tab moved the keyboard out of the text.
- Ctrl+M switches Tab to move the keyboard out of the text. The status line shows "Tab moves focus".
  Esc, then Tab, leaves the text once. Read-only text never takes Tab. So no keyboard user is trapped.
- Indent with the unit that the file already uses: a tab, or 2, 4 or 8 spaces (`detectIndent`). Otherwise 4 spaces.
- Auto-indent, closing brackets and quotes, Ctrl+/ comments, folding (Ctrl+Shift+[ and Ctrl+Shift+]).
- No Ctrl+Alt+character keys (`withoutAltGrKeys`). Windows sends AltGr as Ctrl+Alt, and many keyboards type
  \, [ and ] with AltGr. So "fold all" (Ctrl+Alt+[ and Ctrl+Alt+]) has no key.
- Effects: the editor file is 370.0 kB (120.1 kB compressed), 20 kB more. The main JavaScript is 382.4 kB (budget 400 kB).
  Tests: `src/editor/cmEditor.test.ts` runs the real CodeMirror in jsdom.
