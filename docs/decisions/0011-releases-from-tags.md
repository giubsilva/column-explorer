# 0011. Releases built from tags, with signed update files

Status: accepted
Date: 2026-12-19
Issue: #2

## Context
Until 0.5.0 the owner built each installer on his PC and attached it to the release by hand.
The update notices of issue #2 need signed update files and a `latest.json` on each release.
A hand build cannot prove which commit it came from, and the signing key would have to be on the PC.

## Options
### A. Keep hand builds, sign on the owner's PC
- Pros: no new workflow.
- Cons: the signing key sits on a PC. Nothing proves the installer matches a commit. Easy to forget a step.

### B. A workflow builds from a tag and publishes the release at once
- Pros: no hand steps.
- Cons: a wrong tag reaches all users with no last look.

### C. A workflow builds from a tag and makes a draft; the owner publishes it
- Pros: each release comes from a commit on `main`, built on a clean machine. The signing key never leaves GitHub. The owner reads the draft before users see it.
- Cons: one more click per release. A third-party action (`tauri-action`) gets write access to releases.

## Decision
Option C, in `.github/workflows/release.yml`:
- It runs only for tags `vX.Y.Z` (stable versions only) on a commit that is on `main`.
- The tag, `package.json`, `tauri.conf.json` and `Cargo.toml` must have the same version, and `CHANGELOG.md` must have its section. `scripts/release/notes.mjs` checks this before the build.
- `tauri-action`, pinned to a commit, builds the installer, signs the update files and uploads them with `latest.json`. It makes a **draft** release. The notes come from the changelog, with the installer's SHA-256.
- The signing key is a secret of the GitHub environment `release`. That environment accepts only `v*` tags and `main`. Other branches and pull requests cannot read it.
- Release-only build settings are in `src-tauri/tauri.release.conf.json`. Local builds and the installer test need no key.
- A release build uses no build caches, so a cache from another run cannot change it.
- A tag ruleset stops anyone from moving or deleting a `v*` tag.
- Run the workflow by hand for a dry run: it builds and signs, keeps the files as a workflow artifact and makes no release.

## Effects
- `docs/release-checklist.md` has the new steps. Nobody builds release installers by hand.
- Losing the private key or its password stops all updates: installed copies would need a manual reinstall. The owner keeps a backup outside GitHub.
- A release build takes longer without caches (about 15 to 20 minutes).
- The installer test (decision 0008) still runs for each tag. The owner publishes the draft only after it passes.
