---
title: Package only the installer and keep hidden panes in the pane list
author: Cohen
date: 2026-12-29
branch: main
id: l-306a1145
scope: repo
status: active
src: agent
touches:
  - package.json
  - src-tauri/tauri.conf.json
  - src/App.tsx
  - src/chat/Composer.tsx
  - src/notify.ts
  - src/pane/PaneView.tsx
  - src/store.ts
  - src/styles.css
  - src/types.ts
  - src/ui/Button/Button.css
---

## Decided
- `build-exe.ps1` outputs only the NSIS installer to `release/`. The user does not want a portable exe packaged.
- Hidden panes stay in the `panes` list in `src/store.ts` with `hidden: true`, so their session keeps running and they return to the same position. Code that treats a pane as visible must check `!p.hidden`, and drag reordering in `src/App.tsx` maps DOM indexes back through `data-pane`.
