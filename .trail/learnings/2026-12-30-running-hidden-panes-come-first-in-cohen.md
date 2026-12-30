---
title: Running hidden panes come first in the hidden-panes bar
author: Cohen
date: 2026-12-30
branch: main
id: l-96f00d2a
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
  - src/pane/HiddenPanes.tsx
  - src/pane/PaneSetup.tsx
  - src/pane/PaneView.tsx
  - src/store.ts
---

## Decided
- The hidden-panes bar in `src/pane/HiddenPanes.tsx` lists panes whose session status is `running` before the other hidden panes. The user asked for 运行中 to come first, so an active hidden pane stays at the front of that bar.
- Panes that are not running keep their relative order. The sort is display-only and does not reorder `panes` in the store.

## Watch out
- Only `running` moves forward. `waiting` and `done` stay with the other hidden panes, because the requested label was 运行中.
