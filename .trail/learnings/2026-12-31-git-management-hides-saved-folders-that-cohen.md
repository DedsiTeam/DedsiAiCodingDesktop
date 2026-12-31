---
title: Git management hides saved folders that are not repositories
author: Cohen
date: 2026-12-31
branch: main
id: l-fe7a2647
scope: repo
status: active
src: agent
touches:
  - src-tauri/src/git.rs
  - src/App.tsx
  - src/GitPanel.tsx
  - src/backend.ts
  - src/pane/HiddenPanes.tsx
  - src/pane/PaneView.tsx
  - src/styles.css
---

## Decided
- Git 管理 lists only saved projects and pane worktrees that sit in a Git work tree. A folder with no .git in itself or its parents stays a saved project and a pane directory, and it is left out of the Git project list.
- overview marks that folder unmanaged instead of returning git's not-a-repository error, so the panel does not select it or show that fatal line.
- A missing directory, an unsaved path, or a real repository that fails for another reason stays in the list with its error.

## Tried and ruled out
- Matching the English fatal text: Git on another language would leave the folder in the list.
- Removing the folder from saved projects: panes still use non-Git project directories.

In the code: src-tauri/src/git.rs overview and inside_git; src/GitPanel.tsx visible targets.
