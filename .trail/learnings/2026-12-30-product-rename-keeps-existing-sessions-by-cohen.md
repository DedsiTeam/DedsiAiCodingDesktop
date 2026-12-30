---
title: Product rename keeps existing sessions by copying the old data directory
author: Cohen
date: 2026-12-30
branch: main
id: l-bc21adae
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
- The product name is `DedsiAiCodingDesktop`. The short brand in `src/App.tsx` is `DedsiAiCoding`, the package and crate are `dedsi-ai-coding-desktop`, and the library crate is `dedsi_ai_coding_desktop_lib`. The GitHub repository is `DedsiTeam/DedsiAiCodingDesktop`.
- The app identifier is `com.dedsi.ai.coding.desktop`, and the debug identifier is `com.dedsi.ai.coding.desktop.dev`. A new identifier opens a new data directory, so `adopt_previous_app_data` in `src-tauri/src/lib.rs` copies `com.dedsi.ai.desktop` or `com.dedsi.ai.desktop.dev` when the new directory has no `dedsi.db`. Existing sessions stay available after the rename.

## Watch out
- Historical learnings still name the old product, identifier, and data directory. Those files stay as the record of the earlier decision. The old identifier strings in `adopt_previous_app_data` are the source directories for that one-time copy.
- The checkout folder is still `C:\Codeing\DedsiAiDesktop`. The path fixture in `src-tauri/src/mcp.rs` uses that folder and is not the product name.
