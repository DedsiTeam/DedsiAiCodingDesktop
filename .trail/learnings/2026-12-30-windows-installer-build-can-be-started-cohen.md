---
title: Windows installer build can be started by double-clicking the batch wrapper
author: Cohen
date: 2026-12-30
branch: main
id: l-6a4d0f9e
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
  - build-exe.ps1
  - package.json
---

## Decided
- Double-clicking `build-exe.bat` at the repo root runs the Windows installer build. The bat changes to its own directory, then calls `powershell.exe -NoProfile -ExecutionPolicy Bypass -File` on `build-exe.ps1`, and pauses so a double-clicked window stays open to show the result.
- The bat stays ASCII with CRLF line endings. `build-exe.ps1` already prints the Chinese progress and the installer path under `release/`, so the bat does not repeat those messages.
- The bat does not replace `npm run build:exe`. That script still calls `build-exe.ps1` the same way.

## Why
- Double-clicking `build-exe.ps1` does not run the build: Windows opens a `.ps1` for editing, and the local execution policy can block an unsigned script. A `.bat` is what Explorer will actually execute on double-click.
- `-ExecutionPolicy Bypass` is required so the double-click path can start the existing script without changing the machine policy.
- Pausing is required because a double-clicked console closes as soon as the script exits, which hides both the installer path and a failure.
- ASCII text avoids garbled Chinese when `cmd.exe` reads the bat under the system code page.

## In the code
- `build-exe.bat` is the double-click entry.
- `build-exe.ps1` remains the installer build: it requires `bun` and `cargo`, builds the NSIS package, and copies it to `release/`.
- `package.json` `build:exe` is `powershell -NoProfile -ExecutionPolicy Bypass -File build-exe.ps1`.

## Watch out
- `bun` and `cargo` still have to be on the PATH that Explorer inherited at login. The bat does not install them.
- Do not run the full installer build just to check that the bat exists.
