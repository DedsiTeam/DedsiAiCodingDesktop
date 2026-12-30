import { useState } from "react";
import { ArrowUpCircle, Cable, RefreshCw, SquareTerminal } from "lucide-react";
import { RailIcon } from "./components/RailIcon";
import { McpPanel } from "./McpPanel";
import { AGENT_LIST } from "./agents";
import { backend } from "./backend";
import type { AgentId } from "./types";
import { Button, Dialog, IconButton } from "./ui";
import "./SettingsPanel.css";

interface CliStatus {
  version?: string | null;
  latest?: string | null;
  checking?: boolean;
  updating?: boolean;
  message?: string;
  error?: string;
}

export function SettingsPanel() {
  const [page, setPage] = useState<"cli" | "mcp">("cli");
  const [open, setOpen] = useState(false);
  const [statuses, setStatuses] = useState<Partial<Record<AgentId, CliStatus>>>({});
  const busy = AGENT_LIST.some(({ id }) => {
    const status = statuses[id];
    return status?.updating || status?.checking;
  });

  function setStatus(id: AgentId, status: CliStatus) {
    setStatuses((current) => ({ ...current, [id]: status }));
  }

  async function check(id: AgentId, previous?: string) {
    try {
      const version = await backend.cliVersion(id);
      if (!version) return setStatus(id, { version });
      setStatus(id, { version, checking: true, message: "正在检查更新…" });
      try {
        const latest = await backend.cliUpdateAvailable(id, version);
        const message = latest ? `可更新至 v${latest}` : previous && previous !== version ? "已更新" : "已是最新版";
        setStatus(id, { version, latest, message });
      } catch {
        setStatus(id, { version, message: "无法检查更新" });
      }
    } catch (error) {
      setStatus(id, { error: `检测失败：${error}` });
    }
  }

  function refresh() {
    if (busy) return;
    for (const { id } of AGENT_LIST) {
      setStatus(id, { checking: true });
      void check(id);
    }
  }

  async function update(id: AgentId, version: string) {
    setStatus(id, { version, updating: true, message: "更新中…" });
    try {
      await backend.updateCli(id);
      await check(id, version);
    } catch (error) {
      setStatus(id, { version, error: `更新失败：${error}` });
    }
  }

  return (
    <>
      <IconButton
        label="设置"
        icon={<RailIcon name="settings" />}
        aria-haspopup="dialog"
        onClick={() => {
          setPage("cli");
          setOpen(true);
          refresh();
        }}
      />
      <Dialog
        open={open}
        title="设置"
        width={780}
        className="settings-dialog"
        onClose={() => setOpen(false)}
        footer={<Button onClick={() => setOpen(false)}>关闭</Button>}
      >
        <div className="settings-layout">
          <aside>
            <button aria-current={page === "cli" ? "page" : undefined} onClick={() => setPage("cli")}>
              <SquareTerminal size={16} /> CLI 管理
            </button>
            <button aria-current={page === "mcp" ? "page" : undefined} onClick={() => setPage("mcp")}>
              <Cable size={16} /> MCP 连接器
            </button>
          </aside>
          {page === "mcp" ? <McpPanel /> : (
            <section aria-label="CLI 管理">
              <div className="settings-heading">
                <strong>命令行工具</strong>
                <Button size="sm" icon={<RefreshCw size={13} />} disabled={busy} onClick={refresh}>
                  重新检测
                </Button>
              </div>
              {AGENT_LIST.map(({ id, name }) => {
                const { version, latest, message, error } = statuses[id] ?? {};
                const status = version
                  ? [`已安装 · v${version}`, error || message].filter(Boolean).join(" · ")
                  : error || (version === null ? "未安装" : "检测中…");
                return (
                  <div className="settings-cli" key={id}>
                    <strong>{name}</strong>
                    <span aria-live="polite" className={error ? "settings-error" : undefined} title={status}>
                      {status}
                    </span>
                    {version && latest && (
                      <Button
                        size="sm"
                        icon={<ArrowUpCircle size={14} />}
                        aria-label={`更新 ${name}`}
                        onClick={() => update(id, version)}
                      >
                        更新
                      </Button>
                    )}
                  </div>
                );
              })}
              {AGENT_LIST.some(({ id }) => statuses[id]?.latest) && (
                <small>更新可能中断正在运行的任务，建议等任务结束后再更新。</small>
              )}
            </section>
          )}
        </div>
      </Dialog>
    </>
  );
}
