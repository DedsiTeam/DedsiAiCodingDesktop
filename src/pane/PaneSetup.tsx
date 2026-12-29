import { useState } from "react";
import { Check, Folder, FolderOpen, Trash2 } from "lucide-react";
import { useWorktree } from "./useWorktree";
import { AGENT_LIST } from "../agents";
import { backend } from "../backend";
import { AgentMark } from "../components/Agent";
import { useStore } from "../store";
import type { AgentId, Pane, Project } from "../types";
import { Button, ChoiceCard, ConfirmDialog, IconButton, Indicator, ListItem, SectionLabel } from "../ui";

export function PaneSetup({ pane, onDone, onCancel }: { pane: Pane; onDone: () => void; onCancel?: () => void }) {
  const projects = useStore((s) => s.projects);
  const sessions = useStore((s) => s.sessions);
  const available = useStore((s) => s.available);
  const { bindPane, addProject, removeProject } = useStore.getState();

  const [agent, setAgent] = useState<AgentId>(pane.agent ?? available[0] ?? "grok");
  const [path, setPath] = useState<string | null>(pane.projectPath);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Project | null>(null);

  const { isolated, tree, canOpen, fields, resolve, reset } = useWorktree(path, pane.worktreePath, busy, setError);
  const selectProject = (target: string | null) => {
    if (target === path) return;
    setPath(target);
    reset(target === pane.projectPath ? pane.worktreePath || null : null);
  };

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const add = (target: string) =>
    run(async () => {
      if (!target.trim()) return;
      const project = await addProject(target);
      selectProject(project.path);
    });

  const browse = async () => {
    const picked = await backend.pickFolder();
    if (picked) await add(picked);
  };

  const open = (target: string) =>
    run(async () => {
      if (isolated && (!canOpen || target !== path)) return;
      const cwd = await resolve();
      await bindPane(pane.id, agent, target, cwd);
      onDone();
    });

  const ready = available.includes(agent);

  return (
    <div className="setup">
      <div className="setup-inner">
        <SectionLabel>Agent</SectionLabel>
        <div className="agent-grid">
          {AGENT_LIST.map((a) => {
            const ok = available.includes(a.id);
            return (
              <ChoiceCard
                key={a.id}
                label={a.name}
                hint={ok ? undefined : "未安装 CLI"}
                disabled={!ok}
                selected={agent === a.id && ok}
                icon={<AgentMark agent={a.id} size={32} muted={agent !== a.id || !ok} />}
                onClick={() => !busy && setAgent(a.id)}
              />
            );
          })}
        </div>

        <div className="setup-row">
          <SectionLabel>项目</SectionLabel>
          <Button variant="ghost" size="sm" icon={<FolderOpen size={13} />} disabled={busy} onClick={browse}>
            选择目录
          </Button>
        </div>
        <div className="project-list">
          {projects.map((p) => {
            const count = Object.values(sessions).filter(
              (s) => s.agent === agent && s.projectPath === p.path && s.remoteId,
            ).length;
            return (
              <ListItem
                key={p.path}
                className="project-item"
                icon={<Folder size={15} />}
                title={p.name}
                description={p.path}
                tooltip={p.path}
                selected={path === p.path}
                onClick={() => !busy && selectProject(p.path)}
                onDoubleClick={() => ready && !isolated && open(p.path)}
                extra={
                  <>
                    {count > 0 && <span className="count">{count} 个会话</span>}
                    {path === p.path && <Check size={14} />}
                  </>
                }
                actions={
                  <IconButton
                    size="sm"
                    label={`移除 ${p.name}`}
                    title="从列表移除"
                    icon={<Trash2 size={12} />}
                    disabled={busy}
                    onClick={() => setRemoving(p)}
                  />
                }
              />
            );
          })}
        </div>
        <ConfirmDialog
          open={!!removing}
          title="移除项目"
          confirmLabel="移除"
          onConfirm={() => {
            const target = removing;
            setRemoving(null);
            if (!target) return;
            void run(async () => {
              await removeProject(target.path);
              if (path === target.path) selectProject(null);
            });
          }}
          onCancel={() => setRemoving(null)}
        >
          从列表中移除“<strong>{removing?.name}</strong>”吗？项目目录和会话文件会保留。正在使用该项目的面板会回到选择页。
        </ConfirmDialog>

        {path && fields}

        {error && <p className="setup-error">{error}</p>}

        <div className="setup-footer">
          {onCancel && (
            <Button variant="ghost" disabled={busy} onClick={onCancel}>
              取消
            </Button>
          )}
          <Button
            variant="primary"
            icon={busy ? <Indicator variant="loading" /> : undefined}
            disabled={!path || !ready || busy || !canOpen}
            onClick={() => path && open(path)}
          >
            {isolated && !tree ? "创建并打开" : "打开"}
          </Button>
        </div>
      </div>
    </div>
  );
}
