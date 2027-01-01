import { AGENTS } from "./agents";
import type { AgentId } from "./types";

const STORAGE_KEY = "dedsi:default-ai";

function isAgentId(value: unknown): value is AgentId {
  return typeof value === "string" && value in AGENTS;
}

export function getDefaultAi(): AgentId | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isAgentId(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function setDefaultAi(agent: AgentId | null): void {
  try {
    if (agent) localStorage.setItem(STORAGE_KEY, agent);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage write failures.
  }
}

/**
 * Returns the user's preferred default AI if it is currently available,
 * otherwise falls back to the first available agent.
 */
export function resolveDefaultAi(available: AgentId[]): AgentId | null {
  const saved = getDefaultAi();
  if (saved && available.includes(saved)) return saved;
  return available[0] ?? null;
}
