---
title: Tian grid is a separate two-by-two layout from four columns
author: Cohen
date: 2026-12-30
branch: main
id: l-406aef8d
scope: repo
status: active
src: agent
touches:
  - src/types.ts
  - src/store.ts
  - src/LayoutMenu.tsx
  - src/styles.css
---

## Decided
- 田字布局 is a separate mode, `grid`, labeled 田字布局. `four` already means 一行四个, four columns in one row, so the 2×2 screen could not reuse that mode.
- One screen holds four panes: two columns, and each row is half the pane row minus the 12px gap, at least 240px. Extra panes wrap onto the next row and the grid scrolls. Row height stays half a screen so a fifth pane does not shrink the first four.
- The rail icon for 一行四个 had been drawn as a 2×2, which would look the same as 田字布局. 一行四个 now shows four panes in a row, and 田字布局 uses that 2×2 drawing.

## Tried and ruled out
- Reusing layout `four` for 田字: that mode already places panes in four columns.
- `grid-auto-rows: 1fr`: a fifth pane would shrink every row instead of wrapping below the first screen.

## Watch out
- The half-row percentage is relative to the pane-row content box. The 12px gap has to be subtracted, or the second row spills and four panes no longer fit one screen.

In the code: `src/types.ts` LayoutMode; `src/LayoutMenu.tsx` 田字布局; `src/styles.css` `.layout-grid`; `src/assets/rail/layout-grid.png`; `src/assets/rail/layout-four.png`.
