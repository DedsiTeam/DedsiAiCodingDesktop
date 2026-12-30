---
title: Delete branch only removes a merged local branch that is not current
author: Cohen
date: 2026-12-30
branch: main
id: l-ba03c694
scope: repo
status: active
src: agent
touches:
  - src-tauri/src/git.rs
  - src-tauri/src/lib.rs
  - src/GitPanel.tsx
  - src/backend.ts
  - src/styles.css
---

## Decided
- Git 管理 deletes a local branch with `git branch -d`, after a confirm dialog. The current branch and a branch checked out in another worktree are refused, and an unmerged branch is left in place because `-d` fails instead of dropping commits.
- The toolbar button 删除分支 opens a dialog that lists local branches. The current branch is disabled and marked 当前.

## Tried and ruled out
- `git branch -D`: it would delete an unmerged branch, and this panel does not offer force delete, force push, or hard reset.

In the code: `src-tauri/src/git.rs` `delete_branch`; `src/GitPanel.tsx` delete-branch dialog.
