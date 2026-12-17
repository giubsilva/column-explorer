# 0008. Installer test in CI

Status: accepted
Date: 2026-12-16
Issue: #29

## Context
The release checklist asked for a test on a Windows PC without developer tools. The owner's PC has
Windows 11 Home: it has no Windows Sandbox and no Hyper-V. The owner chose option (c): an automatic
test in CI, plus the hands-on checks on the owner's PC.

## Options
- A. A virtual machine with a Windows evaluation copy, set up by hand.
- B. A second PC.
- C. A CI job on a fresh GitHub Windows machine, plus the owner's PC for what a machine cannot judge.

## Decision
- Option C. `.github/workflows/installer.yml` builds the installer and runs `scripts/installer-smoke-test.ps1`.
- The test installs silently, starts the app, checks its window, stops it, uninstalls silently and checks
  that the exe, the Installed apps entry, the Start menu shortcut, the sign-in entry and the search task are gone.
- It runs for release tags (`v*`), by hand (Actions → Installer test → Run workflow), each Monday and
  for pull requests that change the installer files. It does not run for other pull requests: a
  release build takes too long. It is not a required check.
- The script refuses to run outside CI. On a PC it would replace and remove the installed app.

## Effects
- A release needs a passing installer test on its commit (`docs/release-checklist.md`).
- The GitHub machine has developer tools, so it is not a perfectly clean PC. Display scale, themes,
  USB drives and the admin prompts stay hands-on checks.
- The weekly run finds a break from a Windows or WebView2 update between releases.
