---
title: Assistant replies stay plain text without a background plate
author: Cohen
date: 2026-12-30
branch: main
id: l-c4273131
scope: repo
status: active
replaces: l-0a8d9638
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
- Assistant replies have no background plate. `.msg-assistant-block` in `src/styles.css` is back to plain text on the pane, with no fill, padding, radius, or border. The user asked to remove the light plate because it looked bad.
- User question bubbles still keep `margin-top` and `margin-bottom` of `2rem` on `.msg-user`.

## Tried and ruled out
- A light reply plate, `rgba(255, 255, 255, 0.62)` with padding and a hairline: the user rejected it after seeing it.

## Watch out
- The root font size is 13px, so the `2rem` question spacing is 26px.
