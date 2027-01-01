import { useMemo, useState } from "react";
import { Folder, FolderOpen, Trash2 } from "lucide-react";
import { useWorktree } from "./useWorktree";
import { AGENT_LIST, AGENTS } from "../agents";
import { resolveDefaultAi } from "../aiSettings";
import { backend } from "../backend";
import { AgentMark } from "../components/Agent";
import { useStore } from "../store";
import type { AgentId, Pane, Project } from "../types";
import { Button, ChoiceCard, ConfirmDialog, IconButton, Indicator, ListItem, SectionLabel } from "../ui";

const normPath = (p: string) => p.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();

export function PaneSetup({ pane, onDone, onCancel }: { pane: Pane; onDone: () => void; onCancel?: () => void }) {
  const panes = useStore((s) => s.panes);
  const projects = useStore((s) => s.projects);
  const sessions = useStore((s) => s.sessions);
  const available = useStore((s) => s.available);
  const { bindPane, addProject, removeProject } = useStore.getState();

  const [agent, setAgent] = useState<AgentId>(pane.agent ?? resolveDefaultAi(available) ?? "grok");
  const [path, setPath] = useState<string | null>(pane.projectPath);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Project | null>(null);

  const otherPanes = useMemo(
    () => panes.filter((p) => p.id !== pane.id && p.agent && p.projectPath),
    [panes, pane.id],
  );

  const sameProjectPanes = useMemo(
    () => (path ? otherPanes.filter((p) => normPath(p.projectPath!) === normPath(path)) : []),
    [otherPanes, path],
  );
  const usedAgentsOnProject = useMemo(
    () => new Set(sameProjectPanes.map((p) => p.agent!)),
    [sameProjectPanes],
  );
  const occupiedTrees = useMemo(
    () =>
      new Set(
        sameProjectPanes
          .map((p) => p.worktreePath)
          .filter((w): w is string => Boolean(w))
          .map(normPath),
      ),
    [sameProjectPanes],
  );

  const requireWorktree = sameProjectPanes.length > 0;
  const projectMaxed = Boolean(path && usedAgentsOnProject.size >= AGENT_LIST.length);
  const duplicatePair = Boolean(path && usedAgentsOnProject.has(agent));

  const { isolated, tree, canOpen, fields, resolve, reset } = useWorktree(
    path,
    pane.worktreePath,
    busy,
    setError,
    false,
    { requireWorktree, occupiedTrees },
  );

  const selectProject = (target: string | null) => {
    if (target === path) return;
    setPath(target);
    reset(target === pane.projectPath ? pane.worktreePath || null : null);
    if (target) {
      const used = new Set(
        otherPanes.filter((p) => normPath(p.projectPath!) === normPath(target)).map((p) => p.agent!),
      );
      if (used.has(agent)) {
        const fallback = available.find((a) => !used.has(a));
        if (fallback) setAgent(fallback);
      }
    }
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
      if (duplicatePair || projectMaxed) return;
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
            const alreadyOpen = Boolean(path && usedAgentsOnProject.has(a.id));
            return (
              <ChoiceCard
                key={a.id}
                label={a.name}
                hint={!ok ? "未安装 CLI" : alreadyOpen ? "该项目已打开" : undefined}
                disabled={!ok || alreadyOpen}
                selected={agent === a.id && ok && !alreadyOpen}
                icon={<AgentMark agent={a.id} size={32} />}
                onClick={() => !busy && !alreadyOpen && setAgent(a.id)}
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
            const openedOnProject = otherPanes.filter((op) => normPath(op.projectPath!) === normPath(p.path));
            const openedCount = new Set(openedOnProject.map((op) => op.agent!)).size;
            const allOpened = openedCount >= AGENT_LIST.length;
            const canDoubleClickOpen = ready && !isolated && openedCount === 0;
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
                onDoubleClick={() => canDoubleClickOpen && open(p.path)}
                extra={
                  openedCount > 0 || count > 0 ? (
                    <>
                      {openedCount > 0 && (
                        <span className="count">{allOpened ? `已满 ${openedCount}/${AGENT_LIST.length}` : `已开 ${openedCount}/${AGENT_LIST.length}`}</span>
                      )}
                      {count > 0 && <span className="count">{count} 个会话</span>}
                    </>
                  ) : undefined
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

        {path && !projectMaxed && !duplicatePair && fields}

        {projectMaxed && (
          <p className="setup-error">
            该项目已打开全部 {AGENT_LIST.length} 个 AI 面板（最多 {AGENT_LIST.length} 个），无法继续新建。
          </p>
        )}
        {!projectMaxed && duplicatePair && (
          <p className="setup-error">
            该项目已打开 {AGENTS[agent].name} 面板，一个项目配合同一个 AI 仅支持打开一个面板。
          </p>
        )}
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
            disabled={!path || !ready || busy || !canOpen || duplicatePair || projectMaxed}
            onClick={() => path && open(path)}
          >
            {isolated && !tree ? "创建并打开" : "打开"}
          </Button>
        </div>
      </div>
    </div>
  );
}
