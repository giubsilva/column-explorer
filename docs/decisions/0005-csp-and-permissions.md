# 0005. Content Security Policy and UI permissions

Status: accepted
Date: 2026-12-16
Issue: #22

## Context
The app can run programs: it opens files, has terminals and "Open with". If foreign script ran in the window,
it could use those commands to take over the PC. Before this change there was no Content Security Policy (CSP),
and the UI had Tauri's default permissions.

The UI shows file contents only as text, pictures, media or a PDF frame. React escapes file names and text.

## Options
### A. CSP
- **Strict CSP, styles inline allowed:** scripts only from the app. Pictures and media only from the app, files
  (asset protocol) and `data:`. Connections only to Tauri IPC.
  - Pros: blocks injected scripts, `eval`, remote content, plugins, forms.
  - Cons: `style-src 'unsafe-inline'` is needed, because xterm adds styles at run time.
- **Strict CSP with style nonces only:** breaks xterm, which cannot use a nonce.
- **No CSP:** no protection if a script is ever injected.

### B. UI permissions
- **Only what the UI uses** (events, open path, reveal in Explorer). Pros: smaller surface. Cons: a new UI call needs a new permission.
- **Tauri defaults:** window control, app info and URL opening stay open with no use.
- **Per-command permissions for the app's own commands:** the commands still have to accept any path,
  because the app is a file explorer. Much work for little gain.

## Decision
- CSP (`tauri.conf.json` `csp`):
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' asset: http://asset.localhost data:;`
  `media-src 'self' asset: http://asset.localhost; frame-src asset: http://asset.localhost; connect-src ipc: http://ipc.localhost;`
  `font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'`.
- `devCsp` is the same, plus inline scripts and the Vite server, which live reload needs.
- `dangerousDisableAssetCspModification: ["style-src"]`. Tauri otherwise adds a nonce to `style-src`,
  and the browser then ignores `'unsafe-inline'`. That would break xterm.
- Permissions: `core:event:default`, `opener:allow-open-path` (any path), `opener:allow-reveal-item-in-dir`.
- Kept wide on purpose: open any path, asset protocol scope `**`. A file explorer needs both.
- The app's own commands keep Tauri's default (all allowed). Each command checks its own input,
  for example `check_name` for new names.

## Verification (2026-12-16, release build, WebView2 debugging port)
- Loaded: file pictures (PNG, SVG), `data:` pictures, audio, PDF frame, terminal with its styles.
- Blocked: remote picture, inline script, `eval`, `fetch` of a file. No CSP errors from the app itself.
- Permissions: event listen, open path, reveal and app commands work. `open_url`, window and app commands are refused.

## Effects
- New remote content or a new network request needs a change to this record and to the README privacy note.
- Issue #6 ("Send feedback") will need `opener:allow-open-url`, limited to this repository's URL.
- A new Tauri API call from the UI needs its permission in `src-tauri/capabilities/default.json`.
