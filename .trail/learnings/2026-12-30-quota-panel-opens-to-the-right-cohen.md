---
title: Quota panel opens to the right of its rail button
author: Cohen
date: 2026-12-30
branch: main
id: l-801e064f
scope: repo
status: active
src: agent
touches:
  - src/App.tsx
  - src/LayoutMenu.tsx
  - src/QuotaPanel.tsx
  - src/styles.css
  - src/ui/HoverCard/HoverCard.tsx
---

## Decided
- The quota panel opens to the right of its rail button, with the panel top aligned to the button. The user marked the gauge button and the quota panel and asked to put the panel on the button's right.
- `HoverCard` takes `placement="right"` for this. The default stays below the trigger. The panel's max width shrinks to the space right of the button so it stays on screen.

## Tried and ruled out
- Leaving the quota panel below the button: after the chrome moved to the left rail, the panel dropped over the panes.

In the code: `src/QuotaPanel.tsx` placement right; `src/ui/HoverCard/HoverCard.tsx` right-side placement.
