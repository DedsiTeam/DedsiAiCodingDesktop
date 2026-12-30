---
title: Assistant replies use a light plate and question bubbles get more vertical space
author: Cohen
date: 2026-12-30
branch: main
id: l-0a8d9638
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
  - src/ui/theme.css
---

## Decided
- Assistant replies sit on a light plate in `src/styles.css` `.msg-assistant-block`: full chat width, `rgba(255, 255, 255, 0.62)`, 14px radius, 1px light border, no shadow. The user asked for a light background plate after agreeing the reply should stay full width rather than become a user-style bubble.
- User question bubbles keep their existing bubble style. `.msg-user` adds `margin-top` and `margin-bottom` of `2rem`, because the user asked to pull the vertical spacing around their question bubbles apart by 2rem.
- Thought and tool rows stay outside the reply plate.

## Watch out
- The root font size in `src/ui/theme.css` is 13px, so `2rem` computes to 26px. The chat list gap is still 10px, so the visible gap above and below a question bubble is 36px.
