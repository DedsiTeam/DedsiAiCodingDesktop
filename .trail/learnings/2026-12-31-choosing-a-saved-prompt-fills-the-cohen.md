---
title: Choosing a saved prompt fills the message input
author: Cohen
date: 2026-12-31
branch: main
id: l-f7c4a818
scope: repo
status: active
src: agent
touches:
  - src/chat/Composer.tsx
  - src/chat/PromptPicker.tsx
---

## Decided
- Choosing a saved prompt in the composer dropdown puts the full prompt into the message input and focuses it, so the user can edit before sending. An existing draft stays, and the prompt is appended after a blank line.
- The dropdown no longer sends the prompt on select.

## Tried and ruled out
- Sending the prompt immediately on select: the user asked to adjust the text first.

In the code: src/chat/PromptPicker.tsx onInsert; src/chat/Composer.tsx insertPrompt.
