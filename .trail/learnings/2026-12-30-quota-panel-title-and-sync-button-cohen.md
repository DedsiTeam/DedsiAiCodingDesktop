---
title: Quota panel title and sync button sit on the top row
author: Cohen
date: 2026-12-30
branch: main
id: l-da4eba4a
scope: repo
status: active
src: agent
touches:
  - src/App.tsx
  - src/LayoutMenu.tsx
  - src/QuotaPanel.tsx
  - src/styles.css
  - src/ui/Dropdown/Dropdown.tsx
  - src/ui/HoverCard/HoverCard.tsx
---

## Decided
- The quota panel shows the title `订阅与额度` at the top left, and the sync button on the top right of that same row. The user marked the top of the panel, wrote a title placeholder on the left and `同步按钮` on the right, and asked to move the title to the top.
- The old bottom sync button is removed, because the marked header is where the sync button now sits.

## Tried and ruled out
- Leaving the sync button under the stacked agent cards: the marked header places it on the top right.

In the code: `src/QuotaPanel.tsx` quota header; `src/styles.css` `.quota-header`.
