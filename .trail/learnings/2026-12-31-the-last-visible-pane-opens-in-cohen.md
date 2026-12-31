---
title: The last visible pane opens in fullscreen
author: Cohen
date: 2026-12-31
branch: main
id: l-8c26c752
scope: repo
status: active
src: agent
touches:
  - src/App.tsx
  - src/chat/Composer.tsx
  - src/chat/PromptPicker.tsx
---

## Decided
- When only one pane is visible, that pane enters the existing in-app fullscreen by default, because the user asked the remaining pane to be fullscreen without clicking the button.
- The user can still exit with the pane button or Esc, and it stays out of fullscreen until the visible count leaves one and returns to one. Otherwise the exit would immediately flip back to fullscreen.
- Adding or showing another pane still clears fullscreen, because the multi-pane layout has to come back.

## Watch out
- Fullscreen hides the top bar and the hidden-pane bar, so reopening a hidden pane needs an exit from fullscreen first.
- Do not re-enter fullscreen on every render while one pane stays visible, or the exit button cannot stay exited.

In the code: src/App.tsx solo pane effect sets maximized when the visible count becomes one.
