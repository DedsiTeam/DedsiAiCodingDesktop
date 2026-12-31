---
title: Bottom bar actions follow the hidden pane chips
author: Cohen
date: 2026-12-31
branch: main
id: l-24c998ed
scope: repo
status: active
src: agent
touches:
  - src/App.tsx
  - src/GitPanel.tsx
  - src/PromptPanel.tsx
  - src/QuotaPanel.tsx
  - src/assets/rail/prompts.png
  - src/chat/Composer.tsx
  - src/chat/PromptPicker.tsx
  - src/components/RailIcon.tsx
  - src/pane/HiddenPanes.tsx
---

## Decided
- The bottom-bar buttons 全部收起 and 全部打开 sit immediately after the hidden-pane chips. The user asked them to follow the chip instead of staying pinned to the right edge.

## Watch out
- `.hidden-panes__actions` must not use `margin-left: auto`, or the buttons drift back to the far right.
