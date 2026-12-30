---
title: "Left rail order is new pane, layout, quota, settings"
author: Cohen
date: 2026-12-30
branch: main
id: l-65ef96a3
scope: repo
status: active
replaces: l-2c2dfd46
src: agent
touches:
  - src/App.tsx
  - src/LayoutMenu.tsx
  - src/QuotaPanel.tsx
  - src/styles.css
  - src/ui/HoverCard/HoverCard.tsx
---

## Decided
- Under the logo, the left rail order is 新建面板, layout, quota, then settings. The user numbered the four rail buttons 3, 1, 2, 4 from top to bottom and asked for that order. The logo stays above them.
- Session status badges sit below settings, so a running or waiting count does not shift those four buttons.
- The rail is still 60px, white, and stacked from the top.

## Tried and ruled out
- Keeping quota directly under the logo: the user marked that button as third.

## Watch out
- This replaces the earlier rail order of logo, quota, status, then the pane tools. The quota panel still opens to the right of its button.

In the code: `src/App.tsx` left rail order.
