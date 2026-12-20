# Decision records

One file for each decision with long effects. Read only the file you need.

## Add a decision

1. Copy the template below into `NNNN-short-title.md`. Use the next number.
2. Write the options with their pros and cons. Then write the decision and its effects.
3. Add the file to the list below in the same pull request.
4. Do not change an accepted decision. To change it, add a new record that replaces it.

## Template

```markdown
# NNNN. Title

Status: proposed | accepted | replaced by NNNN
Date: YYYY-MM-DD

## Context
What problem, and what limits apply.

## Options
### A. …
- Pros: …
- Cons: …

## Decision
What we chose and why.

## Effects
What changes, what to watch, what becomes harder.
```

## List

| No. | Decision | Status |
|---|---|---|
| [0001](0001-record-decisions.md) | Record decisions in this folder | accepted |
| [0002](0002-docs-and-writing-style.md) | Doc structure and writing style | accepted |
| [0003](0003-earlier-product-decisions.md) | Earlier product decisions (before 2026-12-16) | accepted |
| [0004](0004-code-checks.md) | Code checks: linters, formatters and CI | accepted |
| [0005](0005-csp-and-permissions.md) | Content Security Policy and UI permissions | accepted |
| [0006](0006-elevated-search-helper.md) | Trust model of the elevated search helper | accepted |
| [0007](0007-test-tools.md) | Test tools for the UI | accepted |
| [0008](0008-installer-test.md) | Installer test in CI | accepted |
| [0009](0009-copy-links-as-links.md) | Copy folder links as links | accepted |
| [0010](0010-list-focus.md) | The file list holds focus, not its rows | accepted |
| [0011](0011-releases-from-tags.md) | Releases built from tags, with signed update files | accepted |
| [0012](0012-update-check-in-the-app.md) | The app checks GitHub for updates | accepted |
| [0013](0013-vite-8-licence-notices.md) | Vite 8, and licence notices in the built app | accepted |
| [0014](0014-editor-tab.md) | Editor tab: how files open and save | accepted |
