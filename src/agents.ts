import type { Agent, AgentId } from "./types";

export const AGENTS: Record<AgentId, Agent> = {
  grok: { id: "grok", name: "Grok Build", mark: "G" },
  agy: { id: "agy", name: "Antigravity", mark: "A" },
  codex: { id: "codex", name: "Codex", mark: "C" },
};

export const AGENT_LIST = Object.values(AGENTS);

export const DEFAULT_PANE_WIDTH = 1000;

export const projectName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

let seq = 0;
export const uid = (prefix = "id") => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;
