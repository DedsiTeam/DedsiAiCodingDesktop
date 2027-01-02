import { useEffect, useRef, type RefObject } from "react";
import { paneCwd, useStore } from "../store";
import { closeTerminals, toggleTerminal, useDocks } from "./state";

/**
 * 监听 Ctrl + ` 快捷切换当前焦点面板的终端，并在面板被移除时自动清理对应终端进程。
 * 供主窗口（App）与独立单面板窗口（StandalonePaneApp）共同复用。
 */
export function useTerminalShortcut(containerRef: RefObject<HTMLElement | null>) {
  const lastPaneRef = useRef<string | null>(null);

  useEffect(() => {
    const remember = (e: Event) => {
      const id = (e.target as Element)?.closest?.<HTMLElement>("[data-pane]")?.dataset.pane;
      if (id) lastPaneRef.current = id;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.code !== "Backquote" || e.repeat || e.isComposing) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const container = containerRef.current;
      const visible = Array.from(container?.querySelectorAll<HTMLElement>("[data-pane][data-session]") ?? []);
      const target = visible.find((el) => el.dataset.pane === lastPaneRef.current) ?? visible[0];
      const pane = useStore.getState().panes.find((p) => p.id === target?.dataset.pane);
      if (!pane || !target?.querySelector(".pane-workspace")) return;
      e.preventDefault();
      e.stopPropagation();
      toggleTerminal(pane.id, paneCwd(pane));
    };
    document.addEventListener("focusin", remember);
    document.addEventListener("pointerdown", remember);
    document.addEventListener("keydown", onKey, true);
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.panes === prev.panes) return;
      for (const id of Object.keys(useDocks.getState())) {
        if (!state.panes.some((p) => p.id === id)) closeTerminals(id);
      }
    });
    return () => {
      document.removeEventListener("focusin", remember);
      document.removeEventListener("pointerdown", remember);
      document.removeEventListener("keydown", onKey, true);
      unsubscribe();
    };
  }, [containerRef]);

  return lastPaneRef;
}
