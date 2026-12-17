# UI (React + TypeScript): code map

## Commands (run in the project folder)

- App with live reload: `npm run tauri dev`
- Type check: `npm run typecheck`. Lint: `npm run lint`. Format: `npm run format`.
- Tests: `npm test`. One file: `npx vitest run src/paths.test.ts`. Coverage: `npm run coverage`.
- All checks: see "Checks" in `CONTRIBUTING.md`

## Tests

- A test file is next to the file it tests: `paths.ts` → `paths.test.ts`.
- Import `describe`, `it` and `expect` from `vitest`.
- Tests never call Rust. Use made-up names, such as "Sam", in paths.
- A module that reads `localStorage` when it loads: use `vi.resetModules()` and a dynamic `import()` in each test.
- Screen tests (`App.test.tsx`): start the fake Rust side with `fakeBackend([...paths])` from `test/fakeBackend.ts`,
  then render `<App />`.
  - Act like a user: `userEvent` clicks and keys. Find items by text, title, label or role. Do not use class names.
  - Check the commands sent with `fake.callsOf("rename_path")`. Make a command fail with `fake.answers.set(...)`.
  - A new Tauri command: add its answer to `fakeBackend.ts`. `fake.unknown` lists commands without one.
- `test/setup.ts` runs before each test file: it adds missing browser features and cleans up after each test.

## Where things are

| Area                                     | Files                                                               | Main exports                 |
| ---------------------------------------- | ------------------------------------------------------------------- | ---------------------------- |
| App state, keyboard, tabs, split screen  | `App.tsx`                                                           | `App`                        |
| One file pane: columns, history, actions | `components/ExplorerPane.tsx`                                       | `ExplorerPane`               |
| Column view, rename box                  | `components/ColumnView.tsx`                                         | `ColumnView`, `RenameBox`    |
| Details view, sorting                    | `components/DetailsView.tsx`                                        | `DetailsView`, `sortEntries` |
| Gallery view                             | `components/Gallery.tsx`                                            | `Gallery`                    |
| Sidebar: places, drives, Linux, pins     | `components/Sidebar.tsx`                                            | `Sidebar`                    |
| Toolbar                                  | `components/Toolbar.tsx`                                            | `Toolbar`                    |
| Tab bar                                  | `components/TabBar.tsx`                                             | `TabBar`, `TAB_COLORS`       |
| Preview panel                            | `components/Preview.tsx`                                            | `Preview`                    |
| Search panel                             | `components/SearchPanel.tsx`, `fileTypes.ts`                        | `SearchPanel`, `FILE_TYPES`  |
| Terminal                                 | `components/TerminalPane.tsx`, `termTitle.ts`, `terminalSchemes.ts` | `TerminalPane`, `parseTitle` |
| Settings                                 | `components/SettingsPanel.tsx`                                      | `SettingsPanel`              |
| Shortcuts list                           | `components/ShortcutsPanel.tsx`, `shortcuts.ts`                     | `SHORTCUTS`                  |
| Right-click menu                         | `components/ContextMenu.tsx`                                        | `ContextMenu`                |
| Confirm dialog                           | `components/ConfirmDialog.tsx`                                      | `confirmDialog`              |
| First-run tutorial                       | `components/TutorialCard.tsx`                                       | `TUTORIAL_STEPS`             |
| File and place icons                     | `components/FileIcon.tsx`, `apps.tsx`                               | `FileIcon`, `EntryIcon`      |
| Apps view                                | `apps.tsx`                                                          | `loadApps`                   |

## Shared modules

| Module          | Purpose                                                            |
| --------------- | ------------------------------------------------------------------ |
| `api.ts`        | Typed calls into Rust (`api.*`). Add each new Tauri command here.  |
| `types.ts`      | Shared types (`Entry`, `SidePlace`, `Column`, …)                   |
| `paths.ts`      | Windows path helpers (`parentOf`, `samePath`, …)                   |
| `format.ts`     | Sizes, dates, file kinds                                           |
| `folderSort.ts` | Each folder's saved sort order                                     |
| `session.ts`    | Saves and restores tabs                                            |
| `windowed.ts`   | Lists over 300 rows draw only the rows in view                     |
| `dnd.ts`        | Drag and drop                                                      |
| `fuzzy.tsx`     | Fuzzy filter and match highlight                                   |
| `sizes.ts`      | Text and icon sizes                                                |
| `perf.ts`       | Start-up timings                                                   |
| `shared.ts`     | `Shared`: app-wide state and actions that every pane uses          |
| `styles.css`    | All styles. Search for the class name. Do not read the whole file. |

## Rules

- The UI calls Rust only through `api.ts`.
- Saved settings use `localStorage`. The keys are listed in `docs/architecture.md`.
- Do not call a side effect inside a `setState` updater. React StrictMode runs updaters twice.
- Handle each promise: `await` it, return it, or add `.catch`. Use `void` only when a failure is harmless.
