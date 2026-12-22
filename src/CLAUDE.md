# UI (React + TypeScript): code map

## Commands (run in the project folder)

- App with live reload: `npm run tauri dev`
- Type check: `npm run typecheck`. Lint: `npm run lint`. Format: `npm run format`.
- Tests: `npm test`. One file: `npx vitest run src/lib/paths.test.ts`. Coverage: `npm run coverage`.
- All checks: see "Checks" in `CONTRIBUTING.md`

## Folders

One folder for each feature. Code that more than one feature uses is in `lib/` or `ui/`.

| Folder      | Feature                                                            |
| ----------- | ------------------------------------------------------------------ |
| `app/`      | App shell: tabs, split screen, app-wide keys, tutorial, help       |
| `explorer/` | One file pane: column, details and gallery views, preview, apps    |
| `search/`   | Search panel and file types                                        |
| `sidebar/`  | Sidebar: places, drives, Linux, pins                               |
| `terminal/` | Terminal tabs                                                      |
| `editor/`   | Editor tab: one text file, save, unsaved changes (CodeMirror)      |
| `settings/` | Settings panel                                                     |
| `updates/`  | Update notices: checks, footer bar, What's new, Settings → Updates |
| `ui/`       | Shared widgets: right-click menu, confirm dialog, icons            |
| `lib/`      | Shared logic: Rust calls, types, paths, formats, drag and drop     |
| `test/`     | Test helpers only                                                  |

## Where things are

| Area                                       | Files                                                               | Main exports                    |
| ------------------------------------------ | ------------------------------------------------------------------- | ------------------------------- |
| App state, keyboard, tabs, split screen    | `app/App.tsx`                                                       | `App`                           |
| App-wide keys                              | `app/appKeys.ts`                                                    | `handleAppKey`                  |
| Tab area: groups, split bar, tab bars      | `app/TabGroups.tsx`                                                 | `TabGroups`                     |
| One group's panes (folder, terminal, text) | `app/TabGroupBody.tsx`                                              | `TabGroupBody`, `loadTerminal`  |
| Top bar buttons                            | `app/TopbarTools.tsx`                                               | `TopbarTools`                   |
| Tab bar                                    | `app/TabBar.tsx`                                                    | `TabBar`, `TAB_COLORS`          |
| Tab bar: ‹ › arrows, wheel, open tab       | `app/useTabScroll.ts`                                               | `useTabScroll`                  |
| Tab menus: right-click, the + menu         | `app/tabMenus.tsx`                                                  | `tabMenus`                      |
| Tabs: open, split, close, names, restore   | `app/useTabs.ts`                                                    | `useTabs`                       |
| Editor tabs: open, Show in folder          | `app/useEditorTabs.ts`                                              | `useEditorTabs`                 |
| Saved settings, sidebar lists              | `app/useAppSettings.ts`                                             | `useAppSettings`, `Theme`       |
| Saved tabs                                 | `app/session.ts`                                                    | `loadSession`, `saveSession`    |
| Shortcuts list                             | `app/ShortcutsPanel.tsx`, `app/shortcuts.ts`                        | `SHORTCUTS`                     |
| First-run tutorial                         | `app/TutorialCard.tsx`                                              | `TUTORIAL_STEPS`                |
| One file pane: view settings, layout       | `explorer/ExplorerPane.tsx`                                         | `ExplorerPane`                  |
| Pane: columns, history, filter, picks      | `explorer/usePaneNavigation.ts`                                     | `usePaneNavigation`             |
| Pane: open, new, rename, delete, paste…    | `explorer/fileActions.tsx`                                          | `fileActions`                   |
| Pane: Sort, View, terminal, New menus      | `explorer/paneMenus.tsx`                                            | `usePaneMenus`, `Menu`          |
| Pane: right-click menus, Shift+F10         | `explorer/rightClickMenu.tsx`                                       | `useRightClickMenus`            |
| Pane: keyboard                             | `explorer/paneKeys.ts`                                              | `handlePaneKey`                 |
| Column view, rename box                    | `explorer/ColumnView.tsx`                                           | `ColumnView`, `RenameBox`       |
| Details view, sorting                      | `explorer/DetailsView.tsx`                                          | `DetailsView`, `sortEntries`    |
| Gallery view                               | `explorer/Gallery.tsx`                                              | `Gallery`                       |
| Preview panel                              | `explorer/Preview.tsx`                                              | `Preview`                       |
| Toolbar                                    | `explorer/Toolbar.tsx`                                              | `Toolbar`                       |
| Each folder's saved sort order             | `explorer/folderSort.ts`                                            | `useFolderSorts`                |
| Long lists (over 300 rows)                 | `explorer/windowed.ts`                                              | `useWindowed`                   |
| File list focus for screen readers         | `explorer/listFocus.ts`                                             | `useListFocus`                  |
| Apps view, app and entry icons             | `explorer/apps.tsx`                                                 | `loadApps`, `EntryIcon`         |
| Search: state, results, grouping           | `search/useSearch.ts`                                               | `useSearch`, `SearchState`      |
| Search: result list and type chips         | `search/SearchResults.tsx`                                          | `SearchResults`                 |
| Search: terms, scoring, highlight          | `search/searchText.tsx`                                             | `termsOf`, `score`, `Words`     |
| Search panel                               | `search/SearchPanel.tsx`, `search/fileTypes.ts`                     | `SearchPanel`, `FILE_TYPES`     |
| Sidebar: folder tree, drive usage bar      | `sidebar/SidebarTree.tsx`                                           | `TreeNode`                      |
| Sidebar                                    | `sidebar/Sidebar.tsx`                                               | `Sidebar`                       |
| Terminal                                   | `terminal/TerminalPane.tsx`, `termTitle.ts`, `terminalSchemes.ts`   | `TerminalPane`, `parseTitle`    |
| Editor tab: file, save, status line        | `editor/EditorPane.tsx` (loaded when first needed)                  | `EditorPane`                    |
| Editor: CodeMirror set-up                  | `editor/cmEditor.ts`                                                | `createEditor`                  |
| Editor: languages, each loaded when needed | `editor/cmLanguages.ts`, `editor/editorLanguages.ts`                | `loadLanguage`, `languageOf`    |
| Editor: unsaved changes, Ctrl+S, on close  | `editor/editorRegistry.ts`                                          | `useDirtyTabs`, `saveEditor`    |
| Editor: which files, labels, messages      | `editor/editorText.ts`                                              | `canEdit`, `editorErrorText`    |
| Editor: ask before the window closes       | `editor/useCloseGuard.ts`                                           | `useCloseGuard`                 |
| Settings                                   | `settings/SettingsPanel.tsx`                                        | `SettingsPanel`                 |
| Updates: checks, install, saved choices    | `updates/useUpdates.ts`, `updates/updatePolicy.ts`                  | `useUpdates`, `checkDue`        |
| Updates: footer bar, What's new, Settings  | `updates/UpdateBar.tsx`, `WhatsNewDialog.tsx`, `UpdatesSection.tsx` | `UpdateBar`, `UpdatesSection`   |
| Right-click menu                           | `ui/ContextMenu.tsx`                                                | `ContextMenu`                   |
| Confirm dialog (2 or 3 buttons)            | `ui/ConfirmDialog.tsx`                                              | `confirmDialog`, `choiceDialog` |
| Send feedback buttons                      | `ui/FeedbackButtons.tsx`                                            | `FeedbackButtons`               |
| File and place icons                       | `ui/FileIcon.tsx`                                                   | `FileIcon`                      |

## Shared logic (`lib/`)

| Module       | Purpose                                                           |
| ------------ | ----------------------------------------------------------------- |
| `api.ts`     | Typed calls into Rust (`api.*`). Add each new Tauri command here. |
| `storage.ts` | Saved settings: `stored(key, fallback)`                           |
| `types.ts`   | Shared types (`Entry`, `SidePlace`, `Column`, …)                  |
| `paths.ts`   | Windows path helpers (`parentOf`, `samePath`, …)                  |
| `format.ts`  | Sizes, dates, file kinds                                          |
| `fuzzy.tsx`  | Fuzzy filter and match highlight                                  |
| `dnd.ts`     | Drag and drop                                                     |
| `sizes.ts`   | Text and icon sizes                                               |
| `perf.ts`    | Start-up timings                                                  |
| `focus.ts`   | Give the keyboard back to the file list (`focusActiveList`)       |
| `shared.ts`  | `Shared`: app-wide state and actions that every pane uses         |

Styles: `src/styles/` has one file for each area (sidebar, explorer, tabs, search, …).
`src/styles.css` imports them in order; a later rule wins, so add a rule to its area's file.
Search for the class name to find its file.

## Tests

- A test file is next to the file it tests: `lib/paths.ts` → `lib/paths.test.ts`.
- Import `describe`, `it` and `expect` from `vitest`.
- Tests never call Rust. Use made-up names, such as "Sam", in paths.
- A module that reads `localStorage` when it loads: use `vi.resetModules()` and a dynamic `import()` in each test.
- Screen tests (`app/App.test.tsx`): start the fake Rust side with `fakeBackend([...paths])` from
  `test/fakeBackend.ts`, then render `<App />`.
  - Act like a user: `userEvent` clicks and keys. Find items by text, title, label or role. Do not use class names.
  - Check the commands sent with `fake.callsOf("rename_path")`. Make a command fail with `fake.answers.set(...)`.
  - A new Tauri command: add its answer to `fakeBackend.ts`. `fake.unknown` lists commands without one.
  - Editor tab tests: `vi.mock("./cmEditor", () => import("../test/fakeCodeMirror"))` and the steps in `test/editorTab.ts`.
  - Keys in the real CodeMirror: `editor/cmEditor.test.ts` sends `keydown` events to `.cm-content`.
- `test/setup.ts` runs before each test file: it adds missing browser features and cleans up after each test.

## Rules

- Put new code in the folder of its feature. Move code to `lib/` or `ui/` when a second feature needs it.
- A feature folder may import from `lib/` and `ui/`. Keep imports between feature folders few.
- The UI calls Rust only through `lib/api.ts`.
- Saved settings use `localStorage`. The keys are listed in `docs/architecture.md`.
- Do not call a side effect inside a `setState` updater. React StrictMode runs updaters twice.
- Handle each promise: `await` it, return it, or add `.catch`. Use `void` only when a failure is harmless.
- Close a tab only through `closePane`. It asks about unsaved changes in an editor tab.
- Import CodeMirror only in `editor/cmEditor.ts` and `editor/cmLanguages.ts`, so it stays out of the start-up JavaScript.
- Load each editor language with `import()` in `editor/cmLanguages.ts`. Do not import a language package directly.
