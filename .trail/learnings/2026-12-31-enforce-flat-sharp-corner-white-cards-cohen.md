---
title: "Enforce flat sharp-corner white cards on #f5f5f5 without liquid glass"
author: Cohen
date: 2026-12-31
branch: main
id: l-e4cb9c99
scope: repo
status: active
replaces: l-6f678c0c
src: agent
touches:
  - src-tauri/tauri.conf.json
  - src/App.tsx
  - src/QuotaPanel.tsx
  - src/SettingsPanel.css
  - src/chat/Composer.tsx
  - src/chat/PromptPicker.tsx
  - src/styles.css
  - src/terminal/TerminalDock.css
  - src/ui/Button/Button.css
  - src/ui/CodeExpand/CodeExpand.css
---

## Decided
- Follow the flat, non-glass Xiaomi Mall (`mi.com/shop`) UI specification documented in `AGENTS.md`: `#f5f5f5` canvas (`--bg` and `src-tauri/tauri.conf.json`), `#ffffff` sharp-corner (`border-radius: 0`) cards with `1px solid #e0e0e0`/`#eeeeee` borders, `#ff6700` theme color (`--theme`), and no `backdrop-filter`, glass gradients, or `--glint` effects.
- In `src/QuotaPanel.tsx` and `src/styles.css`, each quota section header keeps the right-side plan badge/loading indicator vertically centered against the two-line left identity block (`line-height: 1.2`, `gap: 1px`).

## Tried and ruled out
- Liquid glass / frosted glassmorphism (`backdrop-filter`, translucent fills, rounded cards, blue-gray radial canvas): explicitly ruled out by the user and must not be reintroduced.

In the code: `AGENTS.md`, `src/ui/theme.css`, `src/styles.css`, `src/QuotaPanel.tsx`, `src/SettingsPanel.css`, `src/terminal/TerminalDock.css`, `src/ui/**/*.css`, `src/chat/Composer.tsx`, `src-tauri/tauri.conf.json`.
