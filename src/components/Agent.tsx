import antigravityLogo from "../assets/agents/antigravity.svg";
import codexLogo from "../assets/agents/codex.svg";
import grokLogo from "../assets/agents/grok-build.svg";
import type { AgentId, SessionStatus } from "../types";
import { Indicator } from "../ui";

const LOGOS: Record<AgentId, string> = {
  grok: grokLogo,
  agy: antigravityLogo,
  codex: codexLogo,
};

export function AgentMark({ agent, size = 32 }: { agent: AgentId; size?: number }) {
  return (
    <span className={`agent-mark agent-mark--${agent}`} style={{ width: size, height: size }} aria-hidden>
      <img src={LOGOS[agent]} alt="" draggable={false} />
    </span>
  );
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
