---
title: Codex MCP calls need an approval instead of an automatic decline
author: Cohen
date: 2026-12-29
branch: main
id: l-f56f7ad9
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
- Show a permission card for Codex MCP tool calls and answer `mcpServer/elicitation/request` with `accept` and an empty `content` object. Auto-declining the request makes tools such as MyWorkTodos `list_todos` fail even when the server is connected.
- Keep MCP servers in one app-level catalog. Builtin `my-work-todos` stays undeletable and only enabled or scoped. Inject enabled servers when a session opens, and apply project scope against the project path rather than the worktree cwd.

## Tried and ruled out
- Declining Codex elicitation automatically: the panel call never ran.
- Rewriting Codex global `config.toml` for connector changes: thread `mcp_servers.<name>` overrides are enough for this app's sessions and do not replace the CLI table.

## Watch out
- Antigravity ACP ignores disabled MCP entries, so a switched-off or project-scoped server has to be removed from its config and held in app storage until it is global again.
- Grok and Antigravity already load some servers themselves. Skip injecting a server with the same name or URL, or Antigravity registers a duplicate `<name>_<8hex>` server.

In the code: `src-tauri/src/agents/codex.rs` elicitation handling; `src-tauri/src/mcp.rs` catalog and payload builders.
