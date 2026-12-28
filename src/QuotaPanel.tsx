import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Gauge, RefreshCw } from "lucide-react";
import { AGENT_LIST } from "./agents";
import { backend } from "./backend";
import type { Agent, AgentId, Quota } from "./types";
import { Badge, Button, HoverCard, IconButton, Indicator, Progress } from "./ui";

const STALE_MS = 2 * 60_000;

const ACCENT: Record<AgentId, string> = {
  grok: "#7c5cff",
  agy: "#2f7cf6",
  codex: "#10a37f",
};

const levelColor = (left: number, accent: string) => (left <= 15 ? "#e5484d" : left <= 40 ? "#f59e0b" : accent);

interface Entry {
  data?: Quota;
  loading: boolean;
  at: number;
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
  return (
    <section
      className="quota-section"
      aria-label={agent.name}
      style={{ gridColumn: `span ${Math.max(1, q?.groups.length ?? 1)}`, "--accent": accent } as CSSProperties}
    >
      <div className="quota-head">
        <div className="quota-name">
          <strong>{agent.name}</strong>
          {q?.account && <span title={q.account}>{q.account}</span>}
        </div>
        {entry?.loading && <Indicator variant="loading" label="加载中" />}
        {q?.plan && <Badge color={accent}>{q.plan}</Badge>}
      </div>

      {!q ? (
        <div className="quota-hint">正在获取订阅和额度…</div>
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
                          <strong style={{ color: `color-mix(in srgb, ${color} 85%, black)` }}>剩余 {left}%</strong>
                        </div>
                        <Progress value={left} color={color} label={`${agent.name} ${w.label}剩余额度`} />
                        <span
                          className="quota-reset"
                          title={w.resetsAt ? new Date(w.resetsAt).toLocaleString() : undefined}
                        >
                          {resetText(w.resetsAt) || (left === 100 ? "尚未使用" : "\u00a0")}
                        </span>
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

export function QuotaPanel() {
  const [entries, setEntries] = useState<Partial<Record<AgentId, Entry>>>({});
  const latest = useRef(entries);

  const update = useCallback((id: AgentId, patch: Partial<Entry>) => {
    const prev = latest.current[id] ?? { loading: false, at: 0 };
    latest.current = { ...latest.current, [id]: { ...prev, ...patch } };
    setEntries(latest.current);
  }, []);

  const refresh = useCallback(
    (force = false) => {
      for (const { id } of AGENT_LIST) {
        const cur = latest.current[id];
        if (cur?.loading) continue;
        if (!force && cur?.data && Date.now() - cur.at < STALE_MS) continue;
        update(id, { loading: true });
        backend
          .quota(id)
          .then((data) => update(id, { data, loading: false, at: Date.now() }))
          .catch((e) =>
            update(id, {
              loading: false,
              at: Date.now(),
              data: { agent: id, installed: true, plan: null, account: null, groups: [], note: null, error: String(e) },
            }),
          );
      }
    },
    [update],
  );

  useEffect(() => {
    refresh();
  }, [refresh]);
  const onOpenChange = useCallback(
    (open: boolean) => {
      if (open) refresh();
    },
    [refresh],
  );
  const loading = AGENT_LIST.some((a) => entries[a.id]?.loading);
  const columns = AGENT_LIST.reduce((n, a) => n + Math.max(1, entries[a.id]?.data?.groups.length ?? 1), 0);

  return (
    <HoverCard
      label="订阅与额度"
      width={columns * 250 + 40}
      onOpenChange={onOpenChange}
      trigger={(props) => (
        <Button {...props} icon={<Gauge size={15} />}>
          订阅与额度
        </Button>
      )}
    >
      <div className="quota-title">
        <strong>订阅与额度</strong>
        <IconButton
          size="sm"
          label="刷新额度"
          disabled={loading}
          icon={<RefreshCw size={13} className={loading ? "spinning" : undefined} />}
          onClick={() => refresh(true)}
        />
      </div>
      <div className="quota-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {AGENT_LIST.map((a) => (
          <QuotaSection key={a.id} agent={a} entry={entries[a.id]} />
        ))}
      </div>
    </HoverCard>
  );
}
