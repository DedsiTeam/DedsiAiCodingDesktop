import type { Agent, AgentId } from "./types";

export const AGENTS: Record<AgentId, Agent> = {
  grok: { id: "grok", name: "Grok Build" },
  agy: { id: "agy", name: "Antigravity" },
  codex: { id: "codex", name: "Codex" },
};

export const AGENT_LIST = Object.values(AGENTS);

export const projectName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export const sessionCwd = (session: { cwd?: string; projectPath: string }) => session.cwd || session.projectPath;

let seq = 0;
export const uid = (prefix = "id") => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;
