---
title: Agent logos must fit the tile instead of keeping SVG intrinsic size
author: Cohen
date: 2026-12-30
branch: main
id: l-8af0fecf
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
- Agent marks stay fully visible inside the 32px tile. `.agent-mark img` sets min-width, min-height, max-width, and max-height so a grid item cannot keep the SVG intrinsic size. Without that, the Grok cube was taller than the tile and overflow hidden clipped the bottom point.
- The Codex blossom uses a tight viewBox, `168 168 380 380`, instead of scaling the image to 200%. The official file has wide clear space, and the 200% scale made the grid image taller than the tile, so only the top of the knot showed.

In the code: `src/styles.css` `.agent-mark img`; `src/assets/agents/codex.svg` viewBox; `src/components/Agent.tsx` AgentMark.
