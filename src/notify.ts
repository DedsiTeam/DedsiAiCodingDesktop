import { getCurrentWindow } from "@tauri-apps/api/window";
import { isPermissionGranted, onAction, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { AGENTS, projectName } from "./agents";
import { backend } from "./backend";
import { useStore } from "./store";
import type { Session } from "./types";

export type NoticeKind = "done" | "failed" | "stopped" | "waiting";

const BODY: Record<NoticeKind, string> = {
  done: "已完成",
  failed: "执行失败",
  stopped: "已停止",
  waiting: "等待确认",
};

let started: Promise<boolean> | null = null;
let nextId = 1;

function sessionIdOf(extra: Record<string, unknown> | undefined) {
  const id = extra?.sessionId;
  return typeof id === "string" ? id : null;
}

async function openSession(sessionId: string) {
  await backend.reveal();
  useStore.getState().focusSession(sessionId);
  requestAnimationFrame(() => {
    document.querySelector(`[data-session="${CSS.escape(sessionId)}"]`)?.scrollIntoView({
      inline: "nearest",
      block: "nearest",
    });
  });
}

/** Request permission and listen for notification clicks. Safe to call more than once. */
export function startNotifications() {
  started ??= (async () => {
    let granted = await isPermissionGranted();
    if (!granted) granted = (await requestPermission()) === "granted";
    if (!granted) return false;
    await onAction((event) => {
      const sessionId = sessionIdOf(event.notification?.extra);
      if (sessionId) void openSession(sessionId);
    });
    return true;
  })().catch(() => false);
  return started;
}

async function lookingAt(sessionId: string) {
  const shown = useStore.getState().panes.some((pane) => pane.sessionId === sessionId && !pane.hidden);
  if (!shown) return false;
  const win = getCurrentWindow();
  const [visible, focused, minimized] = await Promise.all([win.isVisible(), win.isFocused(), win.isMinimized()]);
  return visible && focused && !minimized;
}

/** Notify when a background session finishes or starts waiting for confirmation. */
export async function notifySession(session: Session, kind: NoticeKind) {
  try {
    if (!(await startNotifications())) return;
    if (await lookingAt(session.id)) return;
  } catch {
    return;
  }
  const id = nextId;
  nextId = nextId >= 0x7ffffffe ? 1 : nextId + 1;
  const agent = AGENTS[session.agent].name;
  sendNotification({
    id,
    title: session.title || agent,
    body: `${BODY[kind]} · ${agent} · ${projectName(session.projectPath)}`,
    extra: { sessionId: session.id },
  });
}
