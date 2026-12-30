---
title: User message bubbles render markdown instead of showing the source
author: Cohen
date: 2026-12-30
branch: main
id: l-067a5bd2
scope: repo
status: active
src: agent
touches:
  - build-dmg.sh
  - build-exe.bat
  - build-exe.ps1
  - bun.lock
  - index.html
  - package.json
  - src-tauri/Cargo.lock
  - src-tauri/Cargo.toml
  - src-tauri/src/agents/acp.rs
  - src-tauri/src/agents/codex.rs
---

## Decided
- User message text in `src/chat/ChatItemView.tsx` renders through the same Markdown component as assistant replies. A user bubble that contains a GFM table, list, or other markdown should show that structure instead of the raw source.
- `.bubble` keeps `white-space: pre-wrap` for any plain fallback, and `.bubble .ui-markdown` sets `white-space: normal` so rendered markdown does not keep the source line breaks twice.
- A user bubble that contains a table stretches to the message width, because CJK table cells otherwise shrink and wrap each name.

## Watch out
- Recall still puts the original markdown source back into the composer. Only the sent bubble is rendered.
