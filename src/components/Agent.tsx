import { AGENTS } from "../agents";
import type { AgentId, SessionStatus } from "../types";
import { Avatar, Indicator } from "../ui";

export function AgentMark({ agent, size, muted }: { agent: AgentId; size?: number; muted?: boolean }) {
  return <Avatar text={AGENTS[agent].mark} size={size} muted={muted} />;
}

export const STATUS_LABEL: Record<SessionStatus, string> = {
  idle: "空闲",
  running: "运行中",
  waiting: "等待确认",
  done: "已完成",
};

const VARIANT = { idle: "idle", running: "loading", waiting: "attention", done: "active" } as const;

export function StatusDot({ status }: { status: SessionStatus }) {
  return <Indicator variant={VARIANT[status]} label={STATUS_LABEL[status]} />;
}
