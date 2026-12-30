---
title: Selected session titles use the theme color
author: Cohen
date: 2026-12-30
branch: main
id: l-be5884af
scope: repo
status: active
src: agent
touches:
  - src/styles.css
  - src/ui/ListItem/ListItem.css
---

## Decided
- Selected session titles in the session list use `--theme` (`#ff6700`). The shared selected list-item title stays `--theme-text` (`#983900`), which reads as dark brown on the session row.

## Tried and ruled out
- Leaving the selected session title on `--theme-text`: the user marked that title and asked for the theme color.

## Watch out
- Scope the override to `.session-list .session-item.is-selected .ui-list-item__title`. Project picker titles keep their own color.

In the code: `src/styles.css` session-list selected title; `src/ui/ListItem/ListItem.css` default selected title.
