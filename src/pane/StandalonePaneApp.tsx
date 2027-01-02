import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useStore } from "../store";
import { closeTerminals, useDocks } from "../terminal/state";
import { useTerminalShortcut } from "../terminal/useTerminalShortcut";
import { Toast } from "../ui";
import { PaneView } from "./PaneView";

const closeError = () => useStore.getState().setError(null);

export function StandalonePaneApp() {
  const ready = useStore((s) => s.ready);
  const error = useStore((s) => s.error);
  const pane = useStore((s) => s.panes[0]);
  const shellRef = useRef<HTMLDivElement>(null);

  useTerminalShortcut(shellRef);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested(() => {
        for (const id of Object.keys(useDocks.getState())) {
          closeTerminals(id);
        }
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, []);

  return (
    <div ref={shellRef} className="standalone-pane-shell">
      {ready && pane ? <PaneView pane={pane} standalone /> : null}
      <Toast message={error} onClose={closeError} />
    </div>
  );
}
