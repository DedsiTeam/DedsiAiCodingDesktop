---
title: Rail icon hover shows on white and quota stacks vertically
author: Cohen
date: 2026-12-30
branch: main
id: l-5ebe29e3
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
- Left rail icons rest with no fill on the white rail. Hover and the open state use a dark translucent circle, `rgba(28, 28, 30, 0.08)`, and the theme color. The old hover only raised a white glass fill, which disappeared on the white rail. The user marked a rail icon and asked to change the hover.
- The quota panel stacks agents and each agent's quota groups from top to bottom, in a 360px panel. The user marked the side-by-side quota panel and asked for a top-to-bottom layout.

## Tried and ruled out
- Keeping the rail icon hover as `rgba(255, 255, 255, 0.72)`: on the white rail that hover is invisible.

In the code: `src/styles.css` rail icon hover and `.quota-grid` / `.quota-groups`; `src/QuotaPanel.tsx` width 360 and a single column.
