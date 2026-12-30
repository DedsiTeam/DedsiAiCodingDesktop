---
title: Reply web links open in the browser on Ctrl+click
author: Cohen
date: 2026-12-30
branch: main
id: l-3020e3ed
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
  - src/store.ts
  - src/styles.css
  - src/types.ts
---

## Decided
- HTTP and HTTPS addresses in assistant replies open in the system browser on Ctrl+click, or Cmd+click on macOS. A plain click leaves the address selectable. The user pointed at localhost URLs in a reply and asked for Ctrl+click.
- A URL written as inline code, such as `http://localhost:11626`, is a link too. remark-gfm does not autolink inside inline code, and the local-path linker only wrapped file paths.
- File path links keep their existing plain-click open behavior. The modifier requirement is only for http and https.

## Tried and ruled out
- Opening these web links on a plain click: the user asked for Ctrl+click, and a plain click is left for selecting the address.

In the code: `src/ui/Markdown/Markdown.tsx` linkify and Link click; `src/chat/ChatItemView.tsx` openLink.
