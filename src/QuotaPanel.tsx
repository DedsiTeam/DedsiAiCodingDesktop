import { useEffect, useSyncExternalStore, type CSSProperties } from "react";
import { RefreshCw } from "lucide-react";
import { AgentMark } from "./components/Agent";
import { RailIcon } from "./components/RailIcon";
import { AGENT_LIST } from "./agents";
import { backend } from "./backend";
import type { Agent, AgentId, Quota } from "./types";
import { Badge, IconButton, HoverCard, Indicator, Progress } from "./ui";

const ACCENT: Record<AgentId, string> = {
  grok: "#7c5cff",
  agy: "#2f7cf6",
  codex: "#EC5F4A",
};

const levelColor = (left: number, accent: string) => (left <= 15 ? "#e5484d" : left <= 40 ? "#f59e0b" : accent);

interface Entry {
  data?: Quota;
  loading: boolean;
}

function resetText(at: number | null) {
  if (!at) return "";
  const mins = Math.max(0, Math.round((at - Date.now()) / 60_000));
  if (mins < 1) return "即将重置";
  if (mins < 60) return `${mins} 分钟后重置`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时 ${mins % 60} 分后重置`;
  return `${Math.floor(hours / 24)} 天 ${hours % 24} 小时后重置`;
}

function QuotaSection({ agent, entry }: { agent: Agent; entry?: Entry }) {
  const q = entry?.data;
  const accent = ACCENT[agent.id];
  const title = agent.name;
  return (
    <section
      className="quota-section"
      aria-label={title}
      style={{ "--accent": accent } as CSSProperties}
    >
      <div className="quota-identity">
        <AgentMark agent={agent.id} size={26} />
        <div className="quota-identity-main">
          <div className="quota-head">
            <strong>{title}</strong>
            <span className="quota-expiry" title={q?.expiresAt ? new Date(q.expiresAt).toLocaleString() : undefined}>
              {q?.expiresAt ? `到期 ${new Date(q.expiresAt).toLocaleDateString("zh-CN")}` : ""}
            </span>
          </div>
          {q && <div className="quota-account" title={q.account ?? undefined}>{q.account || "\u00a0"}</div>}
        </div>
        <div className="quota-plan">
          {entry?.loading && <Indicator variant="loading" label="加载中" />}
          {q?.plan && <Badge color={accent}>{q.plan}</Badge>}
        </div>
      </div>

      {!q ? (
        <div className="quota-hint">{entry?.loading ? "正在获取订阅和额度…" : "点击同步额度"}</div>
      ) : !q.installed ? (
        <div className="quota-hint">未找到 {agent.name} CLI</div>
      ) : (
        <>
          {q.groups.length > 0 && (
            <div className="quota-groups">
              {q.groups.map((g, i) => (
                <div className="quota-group" key={i}>
                  <div className="quota-group-name" title={g.description ?? undefined}>
                    {g.name ?? "全部模型"}
                  </div>
                  {g.windows.map((w, j) => {
                    const left = Math.round(100 - w.usedPercent);
                    const color = levelColor(left, accent);
                    return (
                      <div className="quota-window" key={j}>
                        <div className="quota-row">
                          <span>{w.label}</span>
                          <span
                            className="quota-reset"
                            title={w.resetsAt ? new Date(w.resetsAt).toLocaleString() : undefined}
                          >
                            {resetText(w.resetsAt) || (left === 100 ? "尚未使用" : "\u00a0")}
                          </span>
                          <strong style={{ color: `color-mix(in srgb, ${color} 75%, black)` }}>
                            {w.usedPercent >= 100 ? "已用尽" : `剩余 ${left || "<1"}%`}
                          </strong>
                        </div>
                        <Progress value={left} color={color} label={`${title} ${g.name ?? "全部模型"} ${w.label}剩余额度`} />
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
          {q.note && <div className="quota-note">{q.note}</div>}
          {q.error && <div className="quota-hint quota-error">{q.error}</div>}
        </>
      )}
    </section>
  );
}

let entries: Partial<Record<AgentId, Entry>> = {};
const listeners = new Set<() => void>();
let launchSync = false;

function emit() {
  for (const listener of listeners) listener();
}

function update(id: AgentId, patch: Partial<Entry>) {
  const prev = entries[id] ?? { loading: false };
  entries = { ...entries, [id]: { ...prev, ...patch } };
  emit();
}

function refresh() {
  for (const { id } of AGENT_LIST) {
    if (entries[id]?.loading) continue;
    update(id, { loading: true });
    backend
      .quota(id)
      .then((data) => update(id, { data, loading: false }))
      .catch((e) =>
        update(id, {
          loading: false,
          data: { agent: id, installed: true, plan: null, account: null, expiresAt: null, groups: [], note: null, error: String(e) },
        }),
      );
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function QuotaPanel() {
  const current = useSyncExternalStore(subscribe, () => entries);

  useEffect(() => {
    if (launchSync) return;
    launchSync = true;
    refresh();
  }, []);

  const loading = AGENT_LIST.some((a) => current[a.id]?.loading);

  return (
    <HoverCard
      label="订阅与额度"
      width={360}
      placement="right"
      offsetY={-0.2}
      trigger={(props) => (
        <IconButton {...props} label="订阅与额度" icon={<RailIcon name="quota" />} />
      )}
    >
      <div className="quota-header">
        <strong>订阅与额度</strong>
        <IconButton
          label={loading ? "同步中…" : "点击同步"}
          icon={<RefreshCw size={16} className={loading ? "spinning" : undefined} />}
          aria-busy={loading}
          disabled={loading}
          onClick={refresh}
        />
      </div>
      <div className="quota-grid">
        {AGENT_LIST.map((a) => (
          <QuotaSection key={a.id} agent={a} entry={current[a.id]} />
        ))}
      </div>
    </HoverCard>
  );
}
