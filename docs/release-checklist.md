# Release checklist

Do these steps in order for each release. Issue #2 will move the build into GitHub Actions.

## Prepare

1. Make sure all checks pass on `main`.
2. Choose the version (semver): `0.x.Y` for fixes, `0.X.0` for new features.
3. Set the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
4. In `CHANGELOG.md`, rename **Unreleased** to `[X.Y.Z] - YYYY-MM-DD`. Add a new empty **Unreleased** above it.
5. Merge these changes through a pull request (`chore/release-X.Y.Z`).

## Build

1. Run `npm ci`.
2. Run `npm run tauri build`.
3. Find the installer in `src-tauri/target/release/bundle/nsis/`.
4. Make a SHA-256 checksum: `Get-FileHash <installer> -Algorithm SHA256`.

## Test the installer

1. On GitHub, open **Actions → Installer test** and select **Run workflow** on `main`.
2. Make sure it passes. It installs, starts and uninstalls the app on a fresh Windows machine.
3. Do the checks below on your own PC with the built installer.

- [ ] Install over the previous version. Settings and pinned folders stay.
- [ ] The tutorial opens from its menu item.
- [ ] Open folders in the column, details and gallery views.
- [ ] Rename, new folder, copy, paste, move to the Recycle Bin.
- [ ] Sidebar: drives show their names and used space. A USB drive appears and disappears.
- [ ] Search by name and by content.
- [ ] Open a terminal. Run a command. Close the tab.
- [ ] Restart the app. Tabs come back.
- [ ] Windows 10 and Windows 11. 100% and 150% display scale. Light and dark theme.
- [ ] With instant search on: uninstall and approve the admin prompt. The search task and its Program Files folder are removed.
- [ ] Install your normal version again.

## Publish

1. Tag the merge commit: `git tag vX.Y.Z` and `git push origin vX.Y.Z`.
2. Create the GitHub release from the tag. Paste the version's changelog section as the notes.
3. Attach the installer and add its checksum to the notes.
4. Close the issues that the release finishes.
