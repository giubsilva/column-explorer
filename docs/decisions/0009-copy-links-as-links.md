# 0009. Copy folder links as links

Status: accepted
Date: 2026-12-16
Issue: #31

## Context
The copy followed folder links (junctions and symbolic links). The step 4 tests found two problems:
a link back to a folder above made 63 nested copies, and the "inside itself" check compared path text,
so another spelling of the same folder made the copy repeat until the app crashed.

## Options
- A. Copy each link as a link with the same target, like `robocopy /SJ /SL`. The copy looks like the original.
- B. Skip each link and tell the user which ones were skipped.
- C. Follow links, as before, with a loop check. A link to a large folder still copies all of it.

## Decision
- Option A, the owner's choice.
- Junctions are made with the `junction` crate (MIT, also used by Cargo). It needs no admin rights.
- A symbolic link needs Developer Mode or admin rights. Without them the copy stops with a message
  that names the link. The original stays: a move removes it only after the whole copy succeeded.
- The "inside itself" check resolves both paths (`fs::canonicalize`) before it compares them.
- The copy walks folders with a work list, not recursion, and stops after 256 nested folders.

## Effects
- A copied link points to the same place as the original. A relative symbolic link stays relative.
- A link pasted into the folder it points to is allowed: only the link is copied.
- New rule for Rust code: never follow a link in a copy, and compare folders by resolved path.
