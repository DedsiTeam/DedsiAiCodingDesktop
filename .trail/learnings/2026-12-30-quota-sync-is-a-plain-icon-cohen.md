---
title: Quota sync is a plain icon in the panel header
author: Cohen
date: 2026-12-30
branch: main
id: l-6fe7e7f3
scope: repo
status: active
replaces: l-da4eba4a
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
- The quota panel header keeps `订阅与额度` on the left and a plain refresh icon on the right, because the user marked the orange `点击同步` button and asked for a simple icon with no button.
- The icon's accessible name stays `点击同步`, and it still spins while quota is loading, because the sync action has to remain available after the button label is gone.

## Tried and ruled out
- Keeping the orange sync button in the header: the user marked that button and asked to replace it with an icon.

In the code: `src/QuotaPanel.tsx` header IconButton; `src/styles.css` `.quota-header .ui-icon-btn`.
