---
title: The top bar is a 60px rail on the left
author: Cohen
date: 2026-12-30
branch: main
id: l-ceaba70c
scope: repo
status: active
src: agent
touches:
  - src/App.tsx
  - src/LayoutMenu.tsx
  - src/styles.css
---

## Decided
- The app chrome that used to be the top bar now sits on the left as a 60px rail. The user marked the top bar and asked to move it to the left at that width.
- The rail keeps the logo, quota button, session status, and the pane tools. The brand name stays in the accessibility tree and is hidden visually, because `DedsiAi Dev` does not fit in 60px. Running and waiting badges show the count; the full phrase stays on the title.
- Pane tools sit at the bottom of the rail. The layout menu opens with `align="start"` so it grows into the content area.

## Watch out
- `.app` is a row. Panes, empty states, and the hidden-panes bar live in `.app-main`, otherwise the hidden-panes bar becomes a third column.
- Fullscreen still hides the rail with `.is-fullscreen > .topbar`.

In the code: `src/App.tsx` topbar and app-main; `src/styles.css` `.topbar` width 60px; `src/LayoutMenu.tsx` dropdown align.
