# 0013. Vite 8, and licence notices in the built app

Status: accepted
Date: 2026-12-20
Issue: #25

## Context
Vite 8 builds with Rolldown and Oxc, and minifies CSS with Lightning CSS. Vite 6 used Rollup and esbuild.
Vite 6 kept the licence comments of bundled packages (React, lucide, xterm.js) in the built files.
Vite 8 removes them by default. MIT and ISC ask for the copyright and licence notice in every copy.
The repo has no separate list of the npm licences. Rust crates are checked by `cargo-deny` (decision 0004).

## Options
### A. Keep the licence comments in the bundle (`comments.legal`)
- Pros: the same as with Vite 6. About 1.3 kB.
- Cons: only the comments that the packages put in their code. Some packages have none.

### B. Write one licence file (`build.license`)
- Pros: the full licence text of each bundled package, with its name and version. Made on each build, so it never gets old.
- Cons: about 20 kB more in the app.

### C. Both
- Pros: notices stay in the code and the full texts are in one file.
- Cons: both costs.

## Decision
Option C, in `vite.config.ts`:
- `build.rolldownOptions.output.comments.legal: true` keeps licence comments in the JavaScript.
- `build.license` writes `third-party-licenses.md` next to `index.html`. Tauri puts it in the app with the other UI files.

## Effects
- Main JavaScript 375.7 kB (budget 400 kB). With Vite 6 it was 384.9 kB.
- Production build about 0.6 s. With Vite 6 it was about 4.1 s.
- CSS licence comments (xterm.js) are not kept: Lightning CSS keeps only `/*!` comments.
  The xterm.js notice is still in its JavaScript and in `third-party-licenses.md`.
- A later option: a link to the licence file from About.
