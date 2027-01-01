import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./ui";
import App from "./App";
import { CodeViewerApp } from "./code/CodeViewerApp";
import { startFileDrops } from "./fileDrop";
import { startNotifications } from "./notify";
import { useStore } from "./store";
import { initTheme } from "./theme";
import "./styles.css";

initTheme();

const params = new URLSearchParams(window.location.search);
const isCodeWindow = params.get("mode") === "code";

if (import.meta.env.DEV && !isCodeWindow) {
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

if (!isCodeWindow) {
  void useStore.getState().init();
  void startNotifications();
  void startFileDrops().catch((error) => useStore.getState().setError(String(error)));
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isCodeWindow ? (
      <CodeViewerApp cwd={params.get("cwd") ?? ""} title={params.get("title") ?? ""} />
    ) : (
      <App />
    )}
  </StrictMode>,
);
