# Contributing to Column Explorer

Thank you for helping. This file tells you how to set up, change and check the project.

- To report a bug or ask for a feature, open an [issue](https://github.com/giubsilva/column-explorer/issues/new/choose).
- To report a security problem, read [SECURITY.md](SECURITY.md). Do not open a public issue.
- Everyone in this project follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up (Windows 10 or 11)

1. Install the [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/). Select "Desktop development with C++".
2. Install Rust from [rustup.rs](https://rustup.rs). Accept the defaults.
3. Install [Node.js](https://nodejs.org) 22 or later.
4. Open a new terminal, so that the tools are on your PATH.
5. Clone the repository and run `npm ci` in its folder.
   Then run `git config blame.ignoreRevsFile .git-blame-ignore-revs`, so that `git blame` skips formatting commits.
6. Run `npm run tauri dev`.

The first `tauri dev` compiles the Rust side. This takes a few minutes. Later starts take seconds, and UI changes reload live.

## Find your way

- How the parts fit: [docs/architecture.md](docs/architecture.md).
- Code maps: [src/CLAUDE.md](src/CLAUDE.md) (UI) and [src-tauri/CLAUDE.md](src-tauri/CLAUDE.md) (Rust).
- Terms: [docs/glossary.md](docs/glossary.md).
- Why things are as they are: [docs/decisions/](docs/decisions/).

## Make a change

1. Find or open an issue for the change.
2. Before you write code, write the impact in the issue: the areas the change touches, risks, pros and cons, and effects on performance and security.
3. Make a branch from `main`: `feat/…`, `fix/…`, `docs/…`, `chore/…` or `refactor/…`.
4. Keep one change in each pull request. Do not mix a move or a reformat with a behaviour change.
5. Add or update tests.
6. Add a line under **Unreleased** in `CHANGELOG.md` if users can see the change.
7. Update the code map if you add, move or rename shared code.
8. Run the checks below.
9. Open a pull request and fill in its form.

### Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org): `type: short summary`.
Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `chore`, `ci`, `security`.
Example: `fix: show the names of network drives in the sidebar`.

## Checks

Run these before each commit. All must pass.

| Check | Command | Folder |
|---|---|---|
| Types | `npm run typecheck` | project |
| UI lint | `npm run lint` | project |
| UI format | `npm run format` | project |
| UI tests | `npm test` | project |
| Build | `npm run build` | project |
| Rust lint | `cargo clippy --all-targets -- -D warnings` | `src-tauri` |
| Rust format | `cargo fmt` | `src-tauri` |
| Rust tests | `cargo test` | `src-tauri` |

GitHub runs the same checks on each pull request. It also checks dependency licences and known security holes.
The rules and their reasons are in [docs/decisions/0004-code-checks.md](docs/decisions/0004-code-checks.md).
Fix each lint finding. Never suppress one to make a check pass.

## Rules for code

- The app must never lose user files. Delete moves items to the Recycle Bin.
- Never block the window's main thread on disk or network access.
- Check every path and argument that a Tauri command gets from the UI.
- Each `unsafe` block gets a `// SAFETY:` comment that says why it is safe.
- Tests use temporary folders only.
- Never put personal data in code, tests or commits. Use made-up names.
- Keep a file under about 400 lines.

## Writing

- Rules, procedures and forms: short, direct sentences in the style of ASD-STE100. One instruction in each sentence.
- README, changelog and release notes: plain language.
- UI text: Microsoft Windows writing style. Use sentence case.
- Use the terms in [docs/glossary.md](docs/glossary.md).
- Details: [docs/decisions/0002-docs-and-writing-style.md](docs/decisions/0002-docs-and-writing-style.md).

## The README demo

`docs/media/demo.gif` shows the real UI with made-up files (`scripts/demo/demoBackend.ts`).

1. Change the tour in `scripts/demo/record.mjs` if the UI changed.
2. Run `npm run demo:record`. It needs Microsoft Edge and uses port 1431.
3. Check the GIF before you commit it. To see single frames, set `DEMO_FRAMES` to a folder.

Never put real names, paths or files in the demo.

## Releases

The maintainer makes releases. The steps are in [docs/release-checklist.md](docs/release-checklist.md).
Versions follow [semantic versioning](https://semver.org).
