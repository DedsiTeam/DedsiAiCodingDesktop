---
title: Left rail controls stack from the top on white
author: Cohen
date: 2026-12-30
branch: main
id: l-2c2dfd46
scope: repo
status: active
replaces: l-ceaba70c
src: agent
touches:
  - src/App.tsx
  - src/LayoutMenu.tsx
  - src/styles.css
---

## Decided
- The left rail stacks its controls from the top: logo, quota, session status, then 新建面板, layout, and settings. The user marked the bottom tool group and the empty space under the quota button and asked to swap them, ordered from top to bottom.
- The 60px rail background is white (`--white`). The user asked for that strip to be white.

## Tried and ruled out
- Pinning the pane tools to the bottom of the rail with `margin-top: auto`: the user marked that bottom group and asked to move it up.

## Watch out
- This replaces the earlier note that pane tools sit at the bottom of the rail. The rail is still 60px on the left.

In the code: `src/styles.css` `.topbar` background and `.topbar-actions`.
