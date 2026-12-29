import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import "./ui";
import App from "./App";
import { startNotifications } from "./notify";
import { useStore } from "./store";
import "./styles.css";

if (import.meta.env.DEV) {
  document.title = "DedsiAiDesktop Dev";
  void getCurrentWindow().setTitle("DedsiAiDesktop Dev").catch(() => {});
}

document.addEventListener("contextmenu", (event) => event.preventDefault(), true);

if (!import.meta.env.DEV) {
  document.addEventListener(
    "keydown",
    (event) => {
      const key = event.key.toLowerCase();
      const inspect = event.key === "F12" || (event.ctrlKey && event.shiftKey && ["i", "j", "c"].includes(key)) || (event.ctrlKey && key === "u");
      if (!inspect) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true,
  );
}

void useStore.getState().init();
void startNotifications();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
