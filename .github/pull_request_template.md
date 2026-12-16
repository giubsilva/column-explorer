## What and why

<!-- What changes for the user? Which issue does it close? Example: Closes #5 -->

## Impact

- Areas this change touches:
- Risks:
- Pros:
- Cons:
- Performance: <!-- None, or what you measured against docs/architecture.md budgets -->
- Security and privacy: <!-- None, or new permissions, paths, network, unsafe code -->
- Data safety: <!-- Can this change lose or damage user files? -->

## Checks

- [ ] `npm run typecheck`
- [ ] `cargo test` and `cargo clippy --all-targets` (in `src-tauri`)
- [ ] `npm run build`
- [ ] Tests added or updated for the change
- [ ] Tried in the app (`npm run tauri dev`). What I tried:
- [ ] `CHANGELOG.md` **Unreleased** updated (if users can see the change)
- [ ] Code map updated (if shared code was added, moved or renamed)
- [ ] Decision record added (if the choice has long effects)
- [ ] No personal data in code, tests, screenshots or this text
