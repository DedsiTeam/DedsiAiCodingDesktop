import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./ui";
import { AGENTS } from "./agents";
import App from "./App";
import { CodeViewerApp } from "./code/CodeViewerApp";
import { startFileDrops } from "./fileDrop";
import { startNotifications } from "./notify";
import { StandalonePaneApp } from "./pane/StandalonePaneApp";
import { useStore } from "./store";
import { initTheme } from "./theme";
import type { AgentId } from "./types";
import "./styles.css";

initTheme();

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode");
const isCodeWindow = mode === "code";
const isPaneWindow = mode === "pane";

if (import.meta.env.DEV && !isCodeWindow && !isPaneWindow) {
  document.title = "DedsiAiCodingDesktop Dev";
  void getCurrentWindow().setTitle("DedsiAiCodingDesktop Dev").catch(() => {});
}

document.addEventListener("contextmenu", (event) => event.preventDefault(), true);

if (!import.meta.env.DEV) {
  document.addEventListener(
    "keydown",
    (event) => {
      const key = event.key.toLowerCase();
      if (event.ctrlKey && event.target instanceof Element && event.target.closest(".terminal-screen")) {
        if (key === "u" || (event.shiftKey && key === "c")) return;
      }
      const inspect = event.key === "F12" || (event.ctrlKey && event.shiftKey && ["i", "j", "c"].includes(key)) || (event.ctrlKey && key === "u");
      if (!inspect) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}

if (isPaneWindow) {
  const rawAgent = params.get("agent") ?? "";
  const agent = (rawAgent in AGENTS ? rawAgent : "grok") as AgentId;
  const projectPath = params.get("project") ?? "";
  const worktreePath = params.get("worktree") || null;
  const sessionId = params.get("session") || null;
  const transferId = params.get("transfer") || null;
  void useStore.getState().initStandalonePane({ agent, projectPath, worktreePath, sessionId, transferId });
  void startFileDrops().catch((error) => useStore.getState().setError(String(error)));
} else if (!isCodeWindow) {
  void useStore.getState().init();
  void startNotifications();
  void startFileDrops().catch((error) => useStore.getState().setError(String(error)));
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isCodeWindow ? (
      <CodeViewerApp cwd={params.get("cwd") ?? ""} title={params.get("title") ?? ""} />
    ) : isPaneWindow ? (
      <StandalonePaneApp />
    ) : (
      <App />
    )}
  </StrictMode>,
);
