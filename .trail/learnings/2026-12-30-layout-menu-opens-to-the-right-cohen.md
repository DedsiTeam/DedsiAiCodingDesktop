---
title: Layout menu opens to the right of its rail icon
author: Cohen
date: 2026-12-30
branch: main
id: l-12f9b9d6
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
- The layout menu opens to the right of its rail icon, with the menu top aligned to the icon. The user marked that menu under the layout icon and asked to put it on the icon's right.
- `Dropdown` accepts `placement="right"`. Other menus keep the default below the trigger. Only the layout menu uses the right placement.

## Tried and ruled out
- Opening the layout menu below the icon: on the left rail it covered the pane under the button.

In the code: `src/LayoutMenu.tsx` placement right; `src/ui/Dropdown/Dropdown.tsx` right-side placement.
