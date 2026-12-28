import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./ui";
import App from "./App";
import { useStore } from "./store";
import "./styles.css";

void useStore.getState().init();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
