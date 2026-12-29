---
title: Panes use the project directory and do not create git branches
author: Cohen
date: 2026-12-29
branch: dedsi/p-my8dn3lf-0
id: l-b910903f
scope: repo
status: active
src: agent
touches:
  - src-tauri/src/lib.rs
  - src-tauri/src/worktree.rs
  - src/backend.ts
  - src/pane/PaneSetup.tsx
  - src/pane/PaneView.tsx
  - src/pane/SessionList.tsx
  - src/store.ts
  - src/types.ts
---

## Decided
- Panes work directly in the selected project directory. Opening or restoring a pane must not create a `dedsi/<pane-id>` branch or a git worktree. The user manages branches in the repo.
- Session lists only include sessions whose cwd is that project path. Older worktree sessions stay on disk and are left out of the pane list.
- Do not delete existing `worktrees/` checkouts or `dedsi/*` branches when removing auto-isolation. Those copies may still hold uncommitted work.

## Tried and ruled out
- Keeping automatic worktrees but skipping branch creation: git will not check out the same branch in two worktrees, and the main project directory already occupies the current branch.

In the code: `src/store.ts` binds and restores panes with `projectPath`; `src-tauri/src/worktree.rs` was the creator of `dedsi/<pane-id>`.
