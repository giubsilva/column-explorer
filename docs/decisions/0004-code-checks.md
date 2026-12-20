# 0004. Code checks: linters, formatters and CI

Status: accepted
Date: 2026-12-16

## Context
Every change must pass the same checks, on every PC and on GitHub.
When the checks were added, the code had 84 findings from the strict TypeScript rules,
4 Clippy warnings, and formatting that did not match rustfmt or Prettier.

## Options for the TypeScript rules
### A. Recommended rules only
- Pros: 3 findings; quick.
- Cons: misses promises that nobody waits for. Their errors disappear without a message.

### B. Type-aware recommended rules (`recommendedTypeChecked`)
- Pros: finds promises that nobody waits for and unsafe `any` use. These are real bug sources.
- Cons: 84 findings in old code; about 8 s for each run.

## Options for the old findings
### A. Fix all of them in the pull request that adds the checks
- Cons: mixes code changes with tooling. A big change is hard to review.
### B. Turn off the rules that find them
- Cons: new code gets no protection.
### C. Keep a list of the old findings (`eslint-suppressions.json`) and fix them later
- Pros: new code must pass in full. Old findings get fixed file by file, with review.
- Cons: the list must get shorter over time, not longer.

## Decision
- TypeScript: option B rules, with option C for the old findings.
  - React event props may be async functions (`checksVoidReturn.attributes: false`). React ignores the result.
  - `react-hooks/exhaustive-deps` is an error, so that missing hook dependencies are not ignored.
  - Lint allows no warnings (`--max-warnings 0`).
- Rust: Clippy with warnings as errors. The 4 old warnings were fixed (same behaviour).
- Formatting: rustfmt and Prettier, 120 characters for each line.
  120 changes fewer lines than 100 in the old code, and stays readable in a GitHub diff.
  The code is formatted once, in its own pull request. That commit is in `.git-blame-ignore-revs`.
- Dependencies: `cargo-deny` checks licences, known security holes and sources.
  `npm audit` and GitHub's dependency review check npm packages. Dependabot proposes updates each week.
- GitHub Actions are pinned to a full commit, so a changed tag cannot change the CI.
- cargo-deny is installed as a prebuilt binary. The Docker-based action failed on Docker Hub rate limits.
- CI runs on Windows, because the app is for Windows only.

## Effects
- `npm run lint` fails on a new finding. To fix an old finding, fix the code and run `npx eslint src --prune-suppressions`.
- Never add to the suppressions list to make a check pass.
- Update 2026-12-16: all 84 old findings are fixed (step 5, part A). `eslint-suppressions.json` is deleted.
  Lint now checks all code with no exceptions.
- `main` accepts only changes whose checks pass.

## Update 2026-12-16: licences and skipped updates
- BSL-1.0 (Boost) is allowed. notify 9 needs `xxhash-rust`, which uses it.
  It is permissive and needs no notice in a shipped binary.
- A Dependabot update that needs code changes is closed. `.github/dependabot.yml` skips that version.
  Each skip rule names the issue that does the update and removes the rule (#24, #25, #93).
- The `windows` and `windows-sys` crates stay on the versions that Tauri uses.

## Update 2026-12-19: React Compiler rules (#24)
- ESLint 10 and `eslint-plugin-react-hooks` 7. The plugin's recommended rules now include the React Compiler checks.
- Do not set state straight from an effect. Work the value out during render, keep a loaded value with its key
  (path, query), or set it in the event that causes the change.
- Do not read or write `ref.current` during render. A listener that lives long calls the latest code through
  `useEffectEvent` (React 19.2 or later), not through a ref that render writes.
- A function that gets refs and is called during render is a hook (`usePaneMenus`), so the compiler allows it.
- All 25 findings were fixed. None is suppressed.
  A newer version builds a second copy of these large crates, for no gain.

## Update 2026-12-19: ISC licence
- ISC is allowed. The updater's HTTPS code needs `ring`, `rustls-webpki` and `untrusted`, which use it.
  It is permissive, like MIT. A shipped binary keeps its notice, as for MIT.
