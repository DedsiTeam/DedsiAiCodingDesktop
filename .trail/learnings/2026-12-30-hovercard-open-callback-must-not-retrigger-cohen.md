---
title: HoverCard open callback must not retrigger a panel refresh
author: Cohen
date: 2026-12-30
branch: main
id: l-2cbc76ca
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
- HoverCard reports open changes only when open changes. The callback lives in a ref, because an inline onOpenChange is a new function every render. Git 管理 refreshes when the panel opens, and a changing callback made that refresh run again on every render, so the refresh button stayed on 刷新中 and Git kept spawning.
- The Git rail button sits below settings and opens its panel to the right. The numbered rail order stays 新建面板, layout, quota, settings.

## Tried and ruled out
- Refreshing from an inline onOpenChange while HoverCard listed that callback in the effect dependencies: opening the panel started a refresh loop.

## Watch out
- Quota and settings do not pass onOpenChange. A panel that loads data on open needs this callback to stay stable, or HoverCard must ignore callback identity.

In the code: src/ui/HoverCard/HoverCard.tsx open-change effect; src/GitPanel.tsx refreshes on open.
