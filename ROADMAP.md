# Roadmap

One line for each planned item. The detail and the status are in its GitHub issue.
Finished work moves to [CHANGELOG.md](CHANGELOG.md).

## Project setup (in order)

1. Done: docs, writing rules and community files: contributing, code of conduct, security policy, issue and pull request forms.
2. Done: code checks: linters, formatters, CI on each pull request, protected `main`, dependency and code scanning.
3. Done: security hardening: Content Security Policy, narrower UI permissions ([#22](https://github.com/giubsilva/column-explorer/issues/22)).
4. Test baseline: tests for the UI logic and screens, more Rust data-safety tests, installer test in CI ([#29](https://github.com/giubsilva/column-explorer/issues/29)).
5. Code split by feature: smaller files, one feature for each pull request, no behaviour change.

## Features and fixes

| Item | Issue |
|---|---|
| Copy follows folder links; inside-itself check can be bypassed | [#31](https://github.com/giubsilva/column-explorer/issues/31) |
| Text and icon size steps to the smallest from a too-large saved size | [#32](https://github.com/giubsilva/column-explorer/issues/32) |
| Network drives show their names | [#5](https://github.com/giubsilva/column-explorer/issues/5) |
| Google Drive (G:) has no expand arrow | [#1](https://github.com/giubsilva/column-explorer/issues/1) |
| Feedback: issue forms, Discussions, "Send feedback" in the app | [#6](https://github.com/giubsilva/column-explorer/issues/6) |
| First release on GitHub Releases, Install section in the README | [#3](https://github.com/giubsilva/column-explorer/issues/3) |
| Update notices for installed copies | [#2](https://github.com/giubsilva/column-explorer/issues/2) |
| Built-in text editor tab | [#4](https://github.com/giubsilva/column-explorer/issues/4) |
