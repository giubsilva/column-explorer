# Release checklist

Do these steps in order for each release. The workflow `.github/workflows/release.yml` builds the release.
Reasons: [decision 0011](decisions/0011-releases-from-tags.md).

## One-time setup

Do these steps once. They are done when the workflow's dry run passes.

1. Make the signing key on your PC: `npx tauri signer generate -w "$HOME\.tauri\column-explorer.key"`. Set a strong password.
2. Keep a backup of the key file and its password outside GitHub, for example in a password manager. Without them, installed copies cannot get updates.
3. Never commit the key file. Never paste the private key or its password in an issue, a pull request or a chat.
4. On GitHub, open **Settings → Environments → release**. Add 2 secrets:
   - `TAURI_SIGNING_PRIVATE_KEY`: the text in the key file.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password.
5. Put the public key (`column-explorer.key.pub`) in `src-tauri/tauri.conf.json`, under `plugins.updater.pubkey`. The build stops without it.
   A new key pair stops updates for all installed copies: use a new key only if the old one is lost or leaked.
6. Open **Actions → Release** and select **Run workflow** on `main`. This is a dry run: it builds and signs, and makes no release. Make sure it passes.
   Its step "Check the update signature" proves that the key in the secrets matches the public key.
7. Test your backup: sign a file with the backup key and password, then check it with the public key.
   - `npx tauri signer sign -f "$HOME\.tauri\column-explorer.key" <file>`
   - `node scripts/release/verify-sig.mjs <file>`. It must say "OK" and the key ID in `tauri.conf.json`.

## Prepare

1. Make sure all checks pass on `main`.
2. Choose the version (semver): `0.x.Y` for fixes, `0.X.0` for new features. Stable versions only: no `-beta`.
3. Set the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
4. In `CHANGELOG.md`, rename **Unreleased** to `[X.Y.Z] - YYYY-MM-DD: short title`. Add a new empty **Unreleased** above it.
   The release title is "Column Explorer X.Y.Z: short title".
   The app shows this section in **What's new** (`latest.json`). An edit of the draft notes does not change it.
5. Merge these changes through a pull request (`chore/release-X.Y.Z`).
6. Check the release: `node scripts/release/notes.mjs check vX.Y.Z`. It must say the tag is ready.

## Build

1. Tag the merge commit on `main`: `git tag vX.Y.Z`, then `git push origin vX.Y.Z`.
2. The tag starts 2 workflows: **Release** and **Installer test**. Make sure both pass. Never publish a draft from a failed **Release** run.
3. A `v*` tag cannot be moved or deleted (ruleset "Protect release tags"). Run Prepare step 6 before you tag.
   - If **Release** fails in the build, select **Re-run jobs** on the run.
   - If **Release** stops at "Check the tag", that version is lost. Fix the cause and release the next patch version.
4. The draft release is on the Releases page. Users cannot see it yet.

## Test the installer

1. Download the installer from the draft release.
2. Make sure its SHA-256 matches the one in the notes: `Get-FileHash <installer> -Algorithm SHA256`.
3. Do the checks below on your own PC.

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

1. Read the draft notes. Edit them if needed.
2. Make sure the assets include the installer, its `.sig` file and `latest.json`.
3. Select **Edit**. Make sure the tag is `vX.Y.Z` and **Set as the latest release** is on.
   Installed copies read `latest.json` from the latest release only.
4. Select **Publish release**. Installed copies find the new version within a day.
5. Close the issues that the release finishes.
6. If the release fixes a security advisory, publish the advisory with the patched version.
