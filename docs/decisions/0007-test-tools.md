# 0007. Test tools for the UI

Status: accepted
Date: 2026-12-16
Issue: #29

## Context
The Rust side had 35 tests. The UI had none: CI checked types, lint, format and the build, but not behaviour.
Step 5 (code split), #24 (new React rules) and #25 (Vite 8) change UI code. They need tests that show
the app still works.

## Options
- A. Vitest with jsdom. Vitest uses the Vite config of the app, so tests see the same code as the build.
- B. Jest. It needs its own TypeScript and module setup, separate from Vite.
- C. Only end-to-end tests that drive the real app window (tauri-driver). They are slow and need a built app.

## Decision
- Option A: Vitest 5 and jsdom. Vitest 5 supports Vite 6, 7 and 8, so #25 does not need a new test tool.
- Test files are next to the code they test: `name.test.ts` or `name.test.tsx`.
- Tests import `describe`, `it` and `expect` from `vitest`. No global names.
- Tests never call the real Rust side. Screen tests use Tauri's fake backend (`mockIPC`) with a made-up
  file system in memory (`src/test/fakeBackend.ts`).
- Screen tests use Testing Library (`@testing-library/react`, `user-event`, `jest-dom`). They act like a user
  and find items by text, title, label or role, so they keep working when files are split (step 5).
- Coverage is reported (`npm run coverage`), not enforced. A required percentage leads to tests that only hit lines.
- The CI job keeps its name "UI (types, lint, build)": the `main` ruleset requires that name.
- Option C can come later, for the release build only.

## Effects
- `npm test` runs in CI and in the checks list in `CONTRIBUTING.md`.
- Development-only packages: 52 more for Vitest and jsdom, 21 more for Testing Library. None ship in the app.
- When Vite moves to a new major version, check that Vitest supports it.
