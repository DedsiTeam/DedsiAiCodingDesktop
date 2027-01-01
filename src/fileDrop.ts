import { useLayoutEffect, type RefObject } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

type DropHandler = (paths: string[]) => void;
const targets = new Map<Element, DropHandler>();

export function useFileDrop(ref: RefObject<HTMLElement | null>, onDrop: DropHandler, parent?: string) {
  useLayoutEffect(() => {
    const target = parent ? ref.current?.closest(parent) : ref.current;
    if (!target) return;
    targets.set(target, onDrop);
    return () => { targets.delete(target); };
  }, [ref, onDrop, parent]);
}

function targetAt(x: number, y: number) {
  let target = document.elementFromPoint(x, y);
  while (target && !targets.has(target)) target = target.parentElement;
  return target;
}

// The code viewer is a separate window. Forward pointer releases outside it
// in screen coordinates so only the chat under the pointer gets the path.
interface CodeDrop { x: number; y: number; path: string }

export function dragCodePath(event: React.PointerEvent, path: string) {
  if (event.button !== 0) return;
  const source = event.currentTarget as HTMLElement;
  const release = (up: PointerEvent) => {
    if (event.pointerId !== up.pointerId) return;
    cleanup();
    if (document.elementFromPoint(up.clientX, up.clientY)) return;
    if (Math.hypot(up.screenX - event.screenX, up.screenY - event.screenY) < 5) return;
    void emitTo("main", "code-path-drop", { x: up.screenX, y: up.screenY, path });
  };
  const cleanup = () => {
    source.removeEventListener("pointerup", release);
    source.removeEventListener("lostpointercapture", cleanup);
  };
  source.setPointerCapture(event.pointerId);
  source.addEventListener("pointerup", release);
  source.addEventListener("lostpointercapture", cleanup);
}

export function startFileDrops() {
  let active: Element | null = null;
  const win = getCurrentWindow();
  const codeDrop = win.listen<CodeDrop>("code-path-drop", async ({ payload }) => {
    const origin = await win.innerPosition();
    const target = targetAt(payload.x - origin.x / window.devicePixelRatio, payload.y - origin.y / window.devicePixelRatio);
    if (target?.matches(".chat")) targets.get(target)?.([payload.path]);
  });
  // Wry uses AppKit view coordinates on macOS and physical pixels on Windows.
  const mac = navigator.userAgent.includes("Macintosh");
  const nativeDrop = win.onDragDropEvent(({ payload }) => {
    const scale = mac ? 1 : window.devicePixelRatio;
    const target = payload.type === "leave" ? null : targetAt(payload.position.x / scale, payload.position.y / scale);
    if (active !== target || payload.type === "drop") {
      active?.classList.remove("is-file-drop");
      active = payload.type === "drop" ? null : target;
      active?.classList.add("is-file-drop");
    }
    if (payload.type === "drop" && target && payload.paths.length) {
      targets.get(target)?.(payload.paths);
    }
  });
  return Promise.all([nativeDrop, codeDrop]);
}
