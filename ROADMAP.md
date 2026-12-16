# Column Explorer: roadmap

What is planned and what is waiting to be fixed. Finished work moves to
[CHANGELOG.md](CHANGELOG.md). Each item has a GitHub issue, linked below:
[all open issues](https://github.com/giubsilva/column-explorer/issues).

---

## 1. Move the project to GitHub (public)

- [x] `git init`, `.gitignore` covers build output, installers and zips
- [x] Public repository created: https://github.com/giubsilva/column-explorer
- [x] MIT licence added
- [ ] Add a short "Install" section in the README that points to the Releases page ([#3](https://github.com/giubsilva/column-explorer/issues/3))
- [ ] Put the existing installers (0.1.0 to 0.4.0) on GitHub Releases instead of in
      the repository. `installer\` stays on this PC only.
- [ ] Workflow from now on: one change per branch, merged into `main` by a pull
      request. CHANGELOG **Unreleased** is updated in the same pull request.

## 2. Feedback and issues on GitHub

Issue [#6](https://github.com/giubsilva/column-explorer/issues/6)

Users need one clear place to report problems and suggest ideas, without needing
to know how GitHub works.

- [ ] **Issue forms** (`.github/ISSUE_TEMPLATE/`):
  - *Bug report*: app version, Windows version, what happened, what was expected,
    steps, screenshot
  - *Feature request*: what you want to do and why
  - `config.yml`: blank issues off, with a link to Discussions for questions
- [ ] **GitHub Discussions** turned on for general feedback, ideas and questions
      (any language welcome)
- [ ] **Labels**: `bug`, `enhancement`, `feedback`, `needs-info`, `good first issue`
- [ ] **In-app "Send feedback"** (Settings and the `?` menu): opens the new-issue page
      in the browser with the app version and Windows build already filled in. The
      app sends nothing by itself. The user sees the issue and posts it.
- [ ] **SECURITY.md** and GitHub's private vulnerability reporting, so security
      problems aren't posted in public
- [ ] README section "Feedback and bugs" with the links

## 3. Updates for installed copies

Issue [#2](https://github.com/giubsilva/column-explorer/issues/2)

Goal: people who installed the app hear about a new version and can install it in
one click. They aren't told about every change on GitHub, only about real releases.

**How it works (the usual way for Tauri desktop apps)**
- [ ] **Releases come only from version tags.** Pushing to `main` never reaches
      users. A release is made by tagging `vX.Y.Z`. A GitHub Actions workflow
      (`tauri-action`) then builds the installer and puts it on GitHub Releases with
      the update file `latest.json`.
- [ ] **Signed updates.** `tauri signer generate` makes a key pair. The private key
      lives only in GitHub Secrets (and in a backup on this PC, outside the repo).
      The public key goes in `tauri.conf.json`. The app refuses any update not
      signed with it.
- [ ] **Updater in the app**: `tauri-plugin-updater` + `tauri-plugin-process`,
      reading `https://github.com/<owner>/<repo>/releases/latest/download/latest.json`.

**When the app checks (common practice for desktop apps)**
- [ ] It checks once, about 10 s after start, in the background, and **at most once
      every 24 hours** (the time of the last check is saved). If it's kept ready in
      the background, it checks again once a day.
- [ ] It doesn't check when offline and stays quiet if the check fails. It tries
      again the next day.
- [ ] It only offers **stable releases**. Drafts and pre-releases are skipped,
      unless the user turns on "Beta versions" in Settings.
- [ ] It **never installs on its own and never interrupts**. A small notice in the
      footer says "Version X.Y.Z is available". It offers *What's new* (the release
      notes), *Install and restart*, *Later* and *Skip this version*.
- [ ] Settings → Updates: "Check for updates automatically" (on by default), a
      "Check now" button, the current version, and the last time it checked.
- [ ] Privacy: the only request is the download of `latest.json` from GitHub.
      There's no tracking. The README says so.

**How often releases come out**
- [ ] Version numbers follow semver: `0.x.Y` for fixes, `0.X.0` for new features.
- [ ] Changes are grouped into a release about every 2 to 4 weeks. Urgent fixes
      (crashes, data loss, security) go out as a patch at once.
- [ ] Each release's notes are copied from CHANGELOG.

**Notes**
- Copies with 0.4.0 or older don't have the updater. Those users install the first
  version that has it by hand, once.
- Later: code-sign the installer (an Authenticode certificate) so Windows
  SmartScreen stops warning on first install. This costs money each year, so it's
  optional.

---

## To do: feedback from users

### Mapped network drives show "Network drive" instead of their names
*Reported 2026-12-16 (user feedback, Windows 11, several mapped drives). Issue [#5](https://github.com/giubsilva/column-explorer/issues/5)*

> It's good that it already finds the mapped drives, but it doesn't show the names
> I gave them. Every one appears as "Network drive", so I can't tell which is which.

Windows Explorer shows the same drives with their names (for example
`Photos (V:)` and `Backups (P:)`), and Column Explorer shows
`Network drive (V:)`.

**Cause:** `one_drive()` in `src-tauri/src/places.rs` only asks local and USB drives
for a label. It skips network drives so that an offline share can't hang the
sidebar. Every network drive then falls back to "Network drive".

**Fix (no network access needed, so it stays fast):**
1. Use the name the user gave the drive in Explorer: the registry value
   `_LabelFromReg` under
   `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\MountPoints2\##server#share`.
2. Otherwise, use what Explorer shows by default: the share name and server,
   `share (\\server) (V:)`. The UNC path comes from `WNetGetConnectionW`.
3. Only if both are missing, use "Network drive".
4. Show the full `\\server\share` path as the tooltip.
5. Test with a connected drive, a disconnected drive and a drive renamed in
   Explorer. The sidebar must still not wait on an offline share.

Also seen in the same screenshot: Google Drive (G:) has no expand arrow ([#1](https://github.com/giubsilva/column-explorer/issues/1)). Check
whether this happens for any reason other than its folder not having loaded yet.

---

## Later
- **Built-in text editor tab** ([#4](https://github.com/giubsilva/column-explorer/issues/4)): open .txt, .md, .json and .log files in a tab and
  save with Ctrl+S. Very large files open read-only, with a warning if the file
  changes on disk.
