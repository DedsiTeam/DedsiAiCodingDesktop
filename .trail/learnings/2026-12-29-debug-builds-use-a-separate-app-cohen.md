---
title: Debug builds use a separate app identity from the installed release
author: Cohen
date: 2026-12-29
branch: main
id: l-448c81de
scope: repo
status: active
src: agent
touches:
  - package.json
  - src-tauri/Cargo.toml
  - src-tauri/build.rs
  - src-tauri/src/lib.rs
  - src-tauri/src/tray.rs
---

## Decided
- Debug builds use identifier `com.dedsi.ai.desktop.dev` and product name `DedsiAiDesktop Dev`. Release and the installed app keep `com.dedsi.ai.desktop`. The two builds otherwise share one window lock, one `%APPDATA%` data directory, and one notification identity, so an installed copy and `bun run app` cannot run side by side.
- `src-tauri/build.rs` applies `tauri.dev.conf.json` for the debug profile, including a plain `cargo` debug build. `bun run app` also passes that file with `--config`.

## Watch out
- Existing sessions stay under `%APPDATA%\com.dedsi.ai.desktop`. The first dev launch after this change starts with an empty data directory.
- Grok and Antigravity MCP files on disk are still machine-wide. Saving connectors in either build updates those CLI configs.

In the code: `src-tauri/build.rs`, `src-tauri/tauri.dev.conf.json`, `package.json` script `app`.
