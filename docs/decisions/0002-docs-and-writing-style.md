# 0002. Doc structure and writing style

Status: accepted
Date: 2026-12-16

## Context
People and AI agents work on the project. A reader should read only what a change needs.
Each fact should live in one place, so that copies do not drift apart.

## Options
### A. Few large files (README with everything, changelog with plans and decisions)
- Pros: easy to start.
- Cons: every task reads many unrelated lines; plans in two places drift apart.

### B. Small files by audience, with code maps next to the code
- Pros: a task reads one small file; code maps load only when the agent works in that folder.
- Cons: more files; links must stay correct.

### Writing style
- ASD-STE100 in full: very clear, but its word list is too narrow for software.
- Plain English with no rules: easy, but sentences get long and terms drift.
- ASD-STE100 writing rules without its word list, plus plain language for users: clear and practical.

## Decision
Option B. Files and their audience:

| File | Audience |
|---|---|
| `README.md` | Users: what it is, install, use, feedback, limits |
| `CONTRIBUTING.md` | Developers: setup, workflow, checks |
| `AGENTS.md` (+ `CLAUDE.md`) | AI agents: rules |
| `src/CLAUDE.md`, `src-tauri/CLAUDE.md` | Agents and developers: code maps |
| `CHANGELOG.md` | Users: changes by version |
| `ROADMAP.md` | Everyone: one line for each planned item, linked to its issue |
| GitHub issues | Everyone: the detail and status of open work |
| `docs/` | Developers: architecture, glossary, decisions, release checklist |

There is no status file. Open work lives in GitHub issues.

Writing style: ASD-STE100 writing rules (no word list) for rules, procedures, code maps and forms.
Plain language (ISO 24495-1) for README, changelog and release notes.
Microsoft Windows writing style for UI text. Terms come from `docs/glossary.md`.

## Effects
- `AGENTS.md` is the shared format that many AI tools read. `CLAUDE.md` imports it.
- Code maps change in the same pull request as the code they describe.
- The changelog keeps only user-facing changes. Technical detail goes in the pull request.
