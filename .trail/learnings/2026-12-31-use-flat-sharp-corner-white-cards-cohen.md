---
title: "Use flat sharp-corner white cards on #f5f5f5 without liquid glass"
author: Cohen
date: 2026-12-31
branch: main
id: l-6f678c0c
scope: repo
status: active
replaces: l-e9219f82
src: agent
touches:
  - src-tauri/tauri.conf.json
  - src/App.tsx
  - src/SettingsPanel.css
  - src/chat/Composer.tsx
  - src/chat/PromptPicker.tsx
  - src/styles.css
  - src/terminal/TerminalDock.css
  - src/ui/Button/Button.css
  - src/ui/CodeExpand/CodeExpand.css
  - src/ui/Dialog/Dialog.css
---

## Decided
- Use a flat, non-glass UI inspired by Xiaomi Mall (mi.com/shop): `#f5f5f5` page background (`--bg`), sharp-corner (`border-radius: 0`) white `#ffffff` cards with crisp `#e0e0e0` / `#eeeeee` borders, and keep the icon's `#ff6700` theme color (`--theme`).
- Do not use liquid glass (`backdrop-filter`, `-webkit-backdrop-filter`, translucent glass fills, or pointer glint overlays).

## Tried and ruled out
- Liquid glass / frosted glassmorphism (`backdrop-filter` blur, translucent gradients, rounded cards, blue-gray radial background): the user explicitly asked to remove liquid glass and switch to flat `#f5f5f5` background with non-rounded `#ffffff` cards.

In the code: `src/ui/theme.css`, `src/styles.css`, `src/SettingsPanel.css`, `src/terminal/TerminalDock.css`, `src/ui/**/*.css`, `src/chat/Composer.tsx`, `src-tauri/tauri.conf.json`.
