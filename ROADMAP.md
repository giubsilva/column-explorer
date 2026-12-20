# Roadmap

One line for each planned item. The detail and the status are in its GitHub issue.
Finished work moves to [CHANGELOG.md](CHANGELOG.md).

## Project setup (in order)

1. Done: docs, writing rules and community files: contributing, code of conduct, security policy, issue and pull request forms.
2. Done: code checks: linters, formatters, CI on each pull request, protected `main`, dependency and code scanning.
3. Done: security hardening: Content Security Policy, narrower UI permissions ([#22](https://github.com/giubsilva/column-explorer/issues/22)).
4. Done: test baseline: tests for the UI logic and screens, more Rust data-safety tests, installer test in CI ([#29](https://github.com/giubsilva/column-explorer/issues/29)).
5. Done: code split by feature: feature folders, smaller files, one feature for each pull request, no behaviour change.

## Features and fixes

| Item | Issue |
|---|---|
| Google Drive (G:) has no expand arrow | [#1](https://github.com/giubsilva/column-explorer/issues/1) |
| Personal OneDrive missing from the sidebar when a work OneDrive is also signed in | [#100](https://github.com/giubsilva/column-explorer/issues/100) |
