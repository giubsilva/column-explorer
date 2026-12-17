# 0006. Trust model of the elevated search helper

Status: accepted
Date: 2026-12-16
Advisories: GHSA-6jqv-78f7-82xm, GHSA-5fm5-98wr-r5h6, GHSA-3qjq-ww99-vvj7

## Context
Instant search reads the NTFS master file table. That needs admin rights.
A helper (a copy of the app exe) runs at every sign-in as a scheduled task with the user's highest rights.
It is installed once, with one admin prompt. The app itself installs per user, in a folder the user can write to.

The review on 2026-12-16 found that elevated code trusted things the user's account can change:
- the helper saved and loaded its index in `%LOCALAPPDATA%` (no admin prompt needed to abuse it),
- the install wrote the task XML to `%TEMP%` and read it back elevated,
- system programs were started by name, so the app's own folder was searched first,
- the Program Files path came from environment variables,
- the install error file was written to `%LOCALAPPDATA%`,
- uninstalling the app left the task and the helper behind.

## Options
### Where the helper keeps its files
- **A user folder (`%LOCALAPPDATA%`):** simple. A program running as the user can redirect it with a link,
  and the helper then writes with admin rights. Rejected.
- **`%ProgramData%`:** users can create folders there by default, so the folder needs its own ACL. More code, easy to get wrong.
- **The helper's own folder in Program Files:** only admins can change it, through the inherited ACL. Chosen.

### How to register the task
- **XML file in the admin-only helper folder:** 3 lines. Chosen.
- **Task Scheduler COM API with the XML as a string:** no file at all, but about 60 lines of COM code. Not needed.

### Removal on uninstall
- **Uninstaller asks for admin rights:** only when the task exists, and not for updates or silent uninstalls.
- **The helper removes itself:** at sign-in, if the app exe that installed it is gone and its drive is connected.
- Both are used. Either one alone leaves cases open (a declined prompt, a silent uninstall).

## Decision
- Elevated code uses only the helper folder `Program Files\Column Explorer\Search helper` for files.
  This covers the exe, `index\`, `task.xml` (deleted after use), `app-path.txt` and `install-error.txt`.
- Program Files comes from `SHGetKnownFolderPath(FOLDERID_ProgramFiles)`. System programs come from `GetSystemDirectoryW`.
  No environment variables are used.
- The pipe client asks for identification only (`SECURITY_IDENTIFICATION`).
- Helper `VERSION` is now 4. The app shows "update" until the user installs the new helper.
  The app removes the old index files from `%LOCALAPPDATA%` (without admin rights) once the new helper runs.
- The uninstaller turns instant search off first (one admin prompt). The helper also removes itself when the app is gone.

## Accepted limits
- **Per-user install.** The elevated install starts from the app's exe in a folder the user can write to.
  A program running as the user could replace that exe before the user approves the admin prompt.
  This is true of any per-user app that asks for admin rights. A per-machine install would avoid it,
  but would need admin rights for every install and update. Kept per-user.
- **File names from the whole drive.** The helper shows the user file names from the whole drive,
  including folders the user cannot open. Everything (voidtools) works the same way.
  The pipe accepts only the user's account, SYSTEM and admins.

## Effects
- Elevated code must not use `%LOCALAPPDATA%`, `%TEMP%` or environment variables. It must start system programs by full path.
- After the update, each user must select "update" for instant search once (admin prompt).
  Until then the old helper keeps its old behaviour.
