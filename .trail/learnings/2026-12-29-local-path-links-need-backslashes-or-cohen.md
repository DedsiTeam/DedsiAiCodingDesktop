---
title: Local path links need backslashes or Explorer opens the Desktop
author: Cohen
date: 2026-12-29
branch: main
id: l-1e7636e8
scope: repo
status: active
src: agent
touches:
  - src-tauri/src/agents/acp.rs
  - src-tauri/src/agents/agy.rs
  - src-tauri/src/agents/codex.rs
  - src-tauri/src/agents/mod.rs
  - src-tauri/src/lib.rs
  - src-tauri/src/storage.rs
  - src-tauri/tauri.conf.json
  - src/App.tsx
  - src/agents.ts
  - src/backend.ts
---

## Decided
- Clicking a local path in a reply opens Explorer. In `src-tauri/src/lib.rs`, pass Windows paths with backslashes to `explorer /select`. Forward slashes make Explorer open the Desktop instead of the file.
- In `src/paths.ts`, linkify only Windows absolute paths, UNC paths, relative paths that contain a slash and an extension, and `./file.ext`. Bare filenames matched too much ordinary text.

## Watch out
- Diff and code enlarge use a centered dialog at `60dvw`, not fullscreen. The user rejected fullscreen enlarge. See `src/ui/Dialog/Dialog.css` and `src/ui/CodeExpand/CodeExpand.tsx`.
