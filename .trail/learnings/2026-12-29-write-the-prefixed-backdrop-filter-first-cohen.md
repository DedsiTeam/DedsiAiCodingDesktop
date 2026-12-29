---
title: Write the prefixed backdrop filter first so release builds keep the blur
author: Cohen
date: 2026-12-29
branch: main
id: l-e9219f82
scope: repo
status: active
src: agent
touches:
  - build-exe.ps1
  - package.json
  - src-tauri/tauri.conf.json
  - src/App.tsx
  - src/chat/Composer.tsx
  - src/notify.ts
  - src/pane/HiddenPanes.tsx
  - src/pane/PaneView.tsx
  - src/store.ts
  - src/styles.css
---

## Decided
- Put `-webkit-backdrop-filter` before `backdrop-filter` in every CSS rule, for example in `src/ui/Surface/Surface.css` and `src/styles.css`. In the opposite order Vite's production minifier drops the standard property, so the dev build blurs but the release build does not.
- Keep the quota panel opaque white in `src/ui/HoverCard/HoverCard.css`. The user found translucent glass there hard to read.
- Do not add box shadows, outer or inset, to the glass styling. The user asked for both to be removed.
