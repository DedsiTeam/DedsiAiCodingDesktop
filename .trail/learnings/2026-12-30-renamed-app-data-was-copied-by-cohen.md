---
title: Renamed app data was copied by hand and the startup copy was removed
author: Cohen
date: 2026-12-30
branch: main
id: l-968d8e69
scope: repo
status: active
replaces: l-bc21adae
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
- App data for the renamed build was copied by hand into `%APPDATA%\com.dedsi.ai.coding.desktop` and `%APPDATA%\com.dedsi.ai.coding.desktop.dev`. The first-launch copy in `src-tauri/src/lib.rs` was removed, because only this machine uses the app and the directories are already in place.
- The app version is `0.0.1` in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`.

## Watch out
- The previous learning said the app copies the old data directory on first launch. That copy no longer runs. A new identifier with an empty data directory starts empty.
