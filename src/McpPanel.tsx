import { useEffect, useState } from "react";
import { Cable, Plus, RefreshCw, Trash2 } from "lucide-react";
import { backend } from "./backend";
import { useStore } from "./store";
import type { McpServer, McpStatus, Pair, Project } from "./types";
import { Button, ConfirmDialog, Dialog, IconButton, Input, Select, Switch, Textarea } from "./ui";

const emptyDraft = (): McpServer => ({
  id: "",
  name: "",
  title: "",
  builtin: false,
  enabled: true,
  projectPath: null,
  transport: "http",
  url: "",
  headers: [],
  command: "",
  args: [],
  env: [],
});

function pairsText(pairs: Pair[]) {
  return pairs.map((pair) => `${pair.name}=${pair.value}`).join("\n");
}

/** 把“每行一个 名称=值”解析成请求头或环境变量。 */
function parsePairs(text: string): Pair[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cut = line.indexOf("=");
      if (cut < 0) return { name: line, value: "" };
      return { name: line.slice(0, cut).trim(), value: line.slice(cut + 1) };
    })
    .filter((pair) => pair.name);
}

function scopeLabel(server: McpServer, projects: Project[]) {
  if (!server.projectPath) return "全部项目";
  return projects.find((project) => project.path.toLowerCase() === server.projectPath?.toLowerCase())?.name ?? server.projectPath;
}

export function McpPanel() {
  const projects = useStore((s) => s.projects);
  const [open, setOpen] = useState(false);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [status, setStatus] = useState<Record<string, McpStatus>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<McpServer | null>(null);
  const [headerText, setHeaderText] = useState("");
  const [envText, setEnvText] = useState("");
  const [argText, setArgText] = useState("");
  const [removing, setRemoving] = useState<McpServer | null>(null);

  const refreshStatus = () => {
    backend
      .mcpStatus()
      .then((list) => setStatus(Object.fromEntries(list.map((item) => [item.id, item]))))
      .catch((e) => setError(String(e)));
  };

  const load = () => {
    setLoading(true);
    setError(null);
    backend
      .listMcp()
      .then((list) => {
        setServers(list);
        refreshStatus();
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  /** 保存整份列表。后端会补回 MyWorkTodos，并拒绝删除它。 */
  const persist = async (next: McpServer[]) => {
    setSaving(true);
    setError(null);
    try {
      const saved = await backend.saveMcp(next);
      setServers(saved);
      refreshStatus();
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openDraft = (server?: McpServer) => {
    const next = server ? { ...server, headers: [...server.headers], env: [...server.env], args: [...server.args] } : emptyDraft();
    setDraft(next);
    setHeaderText(pairsText(next.headers));
    setEnvText(pairsText(next.env));
    setArgText(next.args.join("\n"));
  };

  const saveDraft = async () => {
    if (!draft) return;
    const next: McpServer = {
      ...draft,
      headers: draft.transport === "http" ? parsePairs(headerText) : [],
      env: draft.transport === "stdio" ? parsePairs(envText) : [],
      args: draft.transport === "stdio" ? argText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : [],
    };
    const list = servers.some((server) => server.id && server.id === next.id)
      ? servers.map((server) => (server.id === next.id ? next : server))
      : [...servers, next];
    if (await persist(list)) setDraft(null);
  };

  const scopeOptions = [
    { value: "", label: "全部项目" },
    ...projects.map((project) => ({ value: project.path, label: project.name })),
  ];

  return (
    <>
      <Button icon={<Cable size={15} />} onClick={() => setOpen(true)}>
        MCP
      </Button>
      <Dialog
        open={open}
        title="MCP 连接器"
        width={560}
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>关闭</Button>
            <Button icon={<Plus size={14} />} onClick={() => openDraft()} disabled={saving}>
              添加
            </Button>
          </>
        }
      >
        {/* 已打开的会话不会立刻换连接器，需要重新打开。 */}
        <p className="mcp-hint">改动会在下次打开会话时生效。MyWorkTodos 默认保留，不能删除。</p>
        {error && <p className="mcp-error">{error}</p>}
        <div className="mcp-list">
          {servers.map((server) => {
            const item = status[server.id];
            return (
              <div className="mcp-row" key={server.id || server.name}>
                <div className="mcp-main">
                  <div className="mcp-title">
                    <strong>{server.title}</strong>
                    {server.builtin && <span className="mcp-tag">默认</span>}
                  </div>
                  <div className="mcp-meta">
                    {server.transport === "http" ? server.url : server.command}
                    <span> · {scopeLabel(server, projects)}</span>
                  </div>
                  <div className={item?.state === "connected" ? "mcp-status is-on" : "mcp-status"}>
                    {loading && !item ? "正在检查…" : item?.detail ?? (server.enabled ? "已启用" : "已停用")}
                  </div>
                </div>
                <div className="mcp-actions">
                  <IconButton
                    label="重新检查"
                    size="sm"
                    icon={<RefreshCw size={14} />}
                    onClick={refreshStatus}
                  />
                  {!server.builtin && (
                    <>
                      <Button size="sm" onClick={() => openDraft(server)}>
                        编辑
                      </Button>
                      <IconButton label="删除" size="sm" icon={<Trash2 size={14} />} onClick={() => setRemoving(server)} />
                    </>
                  )}
                  {server.builtin && (
                    <Button size="sm" onClick={() => openDraft(server)}>
                      范围
                    </Button>
                  )}
                  <Switch
                    label={`${server.enabled ? "停用" : "启用"} ${server.title}`}
                    checked={server.enabled}
                    disabled={saving}
                    onChange={(enabled) => void persist(servers.map((item) => (item.id === server.id ? { ...item, enabled } : item)))}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Dialog>

      <Dialog
        open={!!draft}
        title={draft?.builtin ? "MyWorkTodos" : draft?.id ? "编辑连接器" : "添加连接器"}
        width={480}
        onClose={() => setDraft(null)}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>取消</Button>
            <Button variant="primary" onClick={() => void saveDraft()} disabled={saving}>
              保存
            </Button>
          </>
        }
      >
        {draft && (
          <div className="mcp-form">
            {!draft.builtin && (
              <>
                <label>
                  显示名称
                  <Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
                </label>
                <label>
                  名称
                  <Input
                    value={draft.name}
                    placeholder="例如 context7"
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </label>
                <div className="mcp-kind">
                  <Button size="sm" variant={draft.transport === "http" ? "primary" : "default"} onClick={() => setDraft({ ...draft, transport: "http" })}>
                    HTTP
                  </Button>
                  <Button size="sm" variant={draft.transport === "stdio" ? "primary" : "default"} onClick={() => setDraft({ ...draft, transport: "stdio" })}>
                    本地进程
                  </Button>
                </div>
                {draft.transport === "http" ? (
                  <>
                    <label>
                      地址
                      <Input value={draft.url ?? ""} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
                    </label>
                    <label>
                      请求头
                      <Textarea
                        value={headerText}
                        maxHeight={120}
                        placeholder="每行一个，例如 Authorization=Bearer …"
                        onChange={(e) => setHeaderText(e.target.value)}
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <label>
                      命令
                      <Input value={draft.command ?? ""} onChange={(e) => setDraft({ ...draft, command: e.target.value })} />
                    </label>
                    <label>
                      参数
                      <Textarea value={argText} maxHeight={100} placeholder="每行一个参数" onChange={(e) => setArgText(e.target.value)} />
                    </label>
                    <label>
                      环境变量
                      <Textarea
                        value={envText}
                        maxHeight={120}
                        placeholder="每行一个，例如 API_KEY=…"
                        onChange={(e) => setEnvText(e.target.value)}
                      />
                    </label>
                  </>
                )}
              </>
            )}
            {draft.builtin && <p className="mcp-hint">{draft.url}</p>}
            <label>
              作用范围
              <Select
                label="作用范围"
                value={draft.projectPath ?? ""}
                options={scopeOptions}
                onChange={(value) => setDraft({ ...draft, projectPath: value || null })}
              />
            </label>
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={!!removing}
        title="删除连接器"
        confirmLabel="删除"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          const id = removing.id;
          setRemoving(null);
          void persist(servers.filter((server) => server.id !== id));
        }}
      >
        删除后，新打开的会话不再使用 {removing?.title}。
      </ConfirmDialog>
    </>
  );
}
