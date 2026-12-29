import { createContext } from "react";
import { create } from "zustand";
import { uid } from "../agents";
import type { TerminalRuntime } from "./runtime";

export const TerminalPane = createContext<string | null>(null);
export type Tab = {
  id: string;
  cwd: string;
  number: number;
  shell: string;
  status: "starting" | "running" | "exited";
  command?: string;
};

interface Dock {
  open: boolean;
  expanded: boolean;
  active: string;
  tabs: Tab[];
  cwd: string;
  next: number;
}

export const useDocks = create<Record<string, Dock>>(() => ({}));
// Mounted independently from React: a hidden pane keeps parsing output and scrollback.
export const runtimes = new Map<string, TerminalRuntime>();
const initial: Dock = { open: false, expanded: false, active: "", tabs: [], cwd: "", next: 1 };

export function updateDock(pane: string, change: Partial<Dock>) {
  useDocks.setState((state) => ({ [pane]: { ...(state[pane] ?? initial), ...change } }));
}

export function changeTab(pane: string, id: string, change: Partial<Tab>) {
  const dock = useDocks.getState()[pane];
  if (dock?.tabs.some((t) => t.id === id)) {
    updateDock(pane, { tabs: dock.tabs.map((t) => t.id === id ? { ...t, ...change } : t) });
  }
}

export function openTerminal(pane: string, cwd: string, fresh = false, command?: string) {
  const dock = useDocks.getState()[pane] ?? initial;
  const matches = (t: Tab) => t.cwd === cwd && (!command || (t.status !== "exited" && !t.command));
  let tab = fresh ? undefined : (
    dock.tabs.find((t) => t.id === dock.active && matches(t)) ??
    dock.tabs.find((t) => matches(t) && t.status !== "exited")
  );
  if (!tab) {
    tab = { id: uid("term"), cwd, shell: "终端", number: dock.next, status: "starting", command };
    updateDock(pane, { open: true, active: tab.id, tabs: [...dock.tabs, tab], cwd, next: dock.next + 1 });
  } else {
    if (command) changeTab(pane, tab.id, { command });
    updateDock(pane, { open: true, active: tab.id, cwd });
  }
}

export function toggleTerminal(pane: string, cwd: string) {
  if (useDocks.getState()[pane]?.open) updateDock(pane, { open: false, expanded: false });
  else openTerminal(pane, cwd);
}

function dispose(id: string) {
  runtimes.get(id)?.dispose();
  runtimes.delete(id);
}

export function closeTab(pane: string, id: string) {
  const dock = useDocks.getState()[pane];
  if (!dock) return;
  const tabs = dock.tabs.filter((t) => t.id !== id);
  const active = tabs.find((t) => t.id === dock.active) ?? tabs.find((t) => t.cwd === dock.cwd) ?? tabs.at(-1);
  updateDock(pane, { tabs, active: active?.id ?? "", open: !!active, expanded: !!active && dock.expanded });
  dispose(id);
}

export function closeTerminals(pane: string) {
  const dock = useDocks.getState()[pane];
  if (!dock) return;
  for (const t of dock.tabs) dispose(t.id);
  const remaining = { ...useDocks.getState() };
  delete remaining[pane];
  useDocks.setState(remaining, true);
}

export function terminalPrompt(text: string, action: "add" | "explain" | "fix") {
  const prefix = { add: "终端输出", explain: "请解释以下终端输出", fix: "请分析并修复以下终端报错" };
  const length = (text.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length + 1), 3);
  const fence = "`".repeat(length);
  return `${prefix[action]}\n${fence}text\n${text}\n${fence}`;
}
