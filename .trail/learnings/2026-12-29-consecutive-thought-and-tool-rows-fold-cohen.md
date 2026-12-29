---
title: Consecutive thought and tool rows fold into one process row
author: Cohen
date: 2026-12-29
branch: dedsi/p-my8dn3lf-0
id: l-ed5683ad
scope: repo
status: active
src: agent
touches:
  - src-tauri/src/lib.rs
  - src-tauri/src/tray.rs
  - src-tauri/src/worktree.rs
  - src/App.tsx
  - src/backend.ts
  - src/chat/Chat.tsx
  - src/main.tsx
  - src/pane/PaneSetup.tsx
  - src/pane/PaneView.tsx
  - src/pane/SessionList.tsx
---

## Decided
- Consecutive thought and tool rows collapse into one closed row. The closed title is 过程 · N 步, or 进行中 · N 步 while a thought is streaming or a tool is still running. Expanding that row shows the original per-step rows.
- A single thought or a single tool stays as its own row, so one step is not wrapped twice.
- User messages, assistant text, and permission or question cards stay outside the group and split it.

## Why
- Each thought and tool was already its own collapsible row. Cohen asked to fold the process further because one turn still filled the chat with a row for every step.

## In the code
- `src/chat/Chat.tsx` `groupChatItems` and `ProcessGroup`.
