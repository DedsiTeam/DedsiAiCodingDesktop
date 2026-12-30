---
title: The pane being operated gets a theme-colored border
author: Cohen
date: 2026-12-30
branch: main
id: l-6ee8d684
scope: repo
status: active
src: agent
touches:
  - src/App.tsx
  - src/LayoutMenu.tsx
  - src/QuotaPanel.tsx
  - src/SettingsPanel.tsx
  - src/agents.ts
  - src/components/Agent.tsx
  - src/pane/PaneSetup.tsx
  - src/pane/PaneView.tsx
  - src/store.ts
  - src/styles.css
---

## Decided
- The pane being operated shows a selected border in the theme color, because the user asked for a selected effect while operating each pane and said the border color can change to the theme color.
- Pointer down or focus inside a pane marks it selected, because either action means that pane is the one being used. The previous pane returns to the normal glass border so only one pane reads as selected.
- A maximized pane stays borderless, because that layout already removes the pane border.

In the code: `src/App.tsx` active pane; `src/pane/PaneView.tsx` is-selected; `src/styles.css` `.ui-surface.pane.is-selected`.
