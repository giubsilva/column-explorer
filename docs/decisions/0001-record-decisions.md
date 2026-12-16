# 0001. Record decisions in this folder

Status: accepted
Date: 2026-12-16

## Context
The project is public. Contributors and AI agents need to know why things are as they are.
Reasons kept in chat history or in long changelog entries get lost or cost time to find.

## Options
### A. One short file for each decision (architecture decision records)
- Pros: one file to read for one question; history stays; a common practice.
- Cons: more files; each needs a little discipline.

### B. A "Decisions" section in the changelog
- Pros: one place.
- Cons: the file grows; a reader must read many unrelated entries.

## Decision
Option A. Each record lists the options with pros and cons, then the decision and its effects.

## Effects
- A pull request with a choice that has long effects adds a record.
- An accepted record is not edited. A new record replaces it.
