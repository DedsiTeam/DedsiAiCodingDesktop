import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  Check,
  CloudDownload,
  GitBranch,
  GitBranchPlus,
  Trash2,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Sparkles,
  Undo2,
} from "lucide-react";
import { AGENTS } from "./agents";
import { resolveDefaultAi } from "./aiSettings";
import { backend, type GitCommit, type GitFile, type GitRepoStatus } from "./backend";
import { RailIcon } from "./components/RailIcon";
import { useStore } from "./store";
import type { Pane, Project } from "./types";
import { Button, ConfirmDialog, Dialog, DiffView, IconButton, Indicator, Input, Select, Textarea, cx } from "./ui";

interface RepoTarget {
  project: Project;
  cwd: string;
  worktree: boolean;
}

type GitTab = "changes" | "history";

const MARKS: Record<string, string> = {
  M: "修改",
  A: "新增",
  D: "删除",
  R: "重命名",
  C: "复制",
  U: "冲突",
  T: "类型变更",
};

function samePath(a: string, b: string) {
  const norm = (path: string) => path.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
  return norm(a) === norm(b);
}

function repoKey(project: string, cwd: string) {
  return `${project}\n${cwd}`;
}

function folderName(path: string) {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

const MAX_DIFF_FILES = 20;
const MAX_DIFF_CHARS = 12000;
const MAX_FILE_DIFF_CHARS = 2400;

function fileChangeLabel(file: GitFile, staged: boolean) {
  if (file.untracked) return "新增";
  const code = (staged ? file.status[0] : file.status[1])?.trim() || file.status.trim()[0] || "";
  return MARKS[code] ?? "修改";
}

function buildCommitPrompt(files: { path: string; label: string }[], diffs: { path: string; diff: string }[], scope: string) {
  const fileList = files.map((item) => `- [${item.label}] ${item.path}`).join("\n");
  const diffText = diffs.map((item) => `### ${item.path}\n${item.diff}`).join("\n\n");
  return [
    "请根据以下 Git 代码改动，生成一条清晰、准确的中文 Git 提交记录（commit message）。",
    "要求：",
    "1. 必须使用简体中文。",
    "2. 第一行用一句简明扼要的话概括本次核心改动（不超过 60 字）。",
    "3. 如果包含多个修改点，空一行后用简洁的 `- ` 列表逐条说清楚这次具体修改了什么；如果只有单一改动，一行即可。",
    "4. 只直接输出提交说明正文，不要包含开场白、解释、Markdown 代码块或多余引号。",
    "5. 不要调用任何工具，也不要读取任何本地文件。",
    "",
    `改动范围：${scope}`,
    "变更文件：",
    fileList,
    "",
    "差异内容：",
    diffText || "（无文本差异，请根据变更文件列表总结）",
  ].join("\n");
}

function targetsOf(projects: Project[], panes: Pane[]): RepoTarget[] {
  const targets: RepoTarget[] = [];
  for (const project of projects) {
    targets.push({ project, cwd: project.path, worktree: false });
    const seen = new Set<string>();
    for (const pane of panes) {
      if (!pane.projectPath || !samePath(pane.projectPath, project.path)) continue;
      const tree = pane.worktreePath?.trim();
      if (!tree || samePath(tree, project.path)) continue;
      const id = tree.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
      if (seen.has(id)) continue;
      seen.add(id);
      targets.push({ project, cwd: tree, worktree: true });
    }
  }
  return targets;
}

function fileMark(file: GitFile, staged: boolean) {
  if (file.untracked) return "未跟踪";
  const code = staged ? file.status[0] : file.status[1];
  return MARKS[code] ?? code;
}

type GitRemote = "fetch" | "pull" | "push" | "sync";

const REMOTE_BUSY: Record<GitRemote, string> = {
  fetch: "获取中",
  pull: "拉取中",
  push: "推送中",
  sync: "同步中",
};

function syncLabel(status: GitRepoStatus) {
  if (!status.upstream) return "无上游";
  const parts = [];
  if (status.ahead) parts.push(`领先 ${status.ahead}`);
  if (status.behind) parts.push(`落后 ${status.behind}`);
  return parts.join(" · ") || "已同步";
}

function formatTime(time: number) {
  if (!time) return "";
  return new Date(time * 1000).toLocaleString("zh-CN", { hour12: false });
}

export function GitRailButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <IconButton label="Git 管理" active={open} icon={<RailIcon name="git" />} onClick={onToggle} />;
}

export function GitWorkspace({
  onClose,
  leaving = false,
  onSlideEnd,
}: {
  onClose: () => void;
  leaving?: boolean;
  onSlideEnd?: () => void;
}) {
  const projects = useStore((s) => s.projects);
  const panes = useStore((s) => s.panes);
  const available = useStore((s) => s.available);
  const defaultAi = resolveDefaultAi(available);
  const targets = useMemo(() => targetsOf(projects, panes), [projects, panes]);
  const [selected, setSelected] = useState<string | null>(null);
  const [statuses, setStatuses] = useState<Record<string, GitRepoStatus>>({});
  const [listed, setListed] = useState(false);
  const visible = useMemo(
    () => (listed ? targets.filter((item) => !statuses[repoKey(item.project.path, item.cwd)]?.unmanaged) : []),
    [listed, targets, statuses],
  );
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GitTab>("changes");
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [preview, setPreview] = useState<{ title: string; text: string } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [generatingCommit, setGeneratingCommit] = useState(false);
  const commitGenSeqRef = useRef(0);
  const [syncReady, setSyncReady] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [branchBase, setBranchBase] = useState("");
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [deletingBranch, setDeletingBranch] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [sideCollapsed, setSideCollapsed] = useState(false);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [remote, setRemote] = useState<GitRemote | null>(null);
  const [discard, setDiscard] = useState<{ paths: string[]; staged: boolean; label: string } | null>(null);

  const target = visible.find((item) => repoKey(item.project.path, item.cwd) === selected) ?? visible[0] ?? null;
  const key = target ? repoKey(target.project.path, target.cwd) : "";
  const status = key ? statuses[key] : undefined;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await backend.gitOverview(targets.map((item) => ({ project: item.project.path, cwd: item.cwd })));
      setStatuses(Object.fromEntries(list.map((item) => [repoKey(item.project, item.cwd), item])));
      setListed(true);
    } catch (reason) {
      setError(String(reason));
    } finally {
      setLoading(false);
    }
  }, [targets]);

  useEffect(() => {
    setListed(false);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!listed) return;
    if (visible.length === 0) {
      if (selected) setSelected(null);
      return;
    }
    if (!selected || !visible.some((item) => repoKey(item.project.path, item.cwd) === selected)) {
      setSelected(repoKey(visible[0].project.path, visible[0].cwd));
    }
  }, [listed, selected, visible]);

  const loadSide = useCallback(async () => {
    if (!target || !status?.ok) return;
    try {
      if (tab === "history") setCommits(await backend.gitHistory(target.project.path, target.cwd));
    } catch (reason) {
      setError(String(reason));
    }
  }, [tab, target, status?.ok]);

  useEffect(() => {
    setPreview(null);
    setPicked(null);
    void loadSide();
  }, [loadSide, key]);

  useEffect(() => {
    setCreatingBranch(false);
    setBranchName("");
    setBranchBase("");
    setBranchError(null);
    setDeletingBranch(false);
    setDeleteTarget("");
    setConfirmDelete(false);
    setDeleteError(null);
    setSyncReady(false);
    commitGenSeqRef.current += 1;
    setGeneratingCommit(false);
  }, [key]);

  const generateCommitMessage = async () => {
    if (!target || !status?.ok || !defaultAi || busy || generatingCommit) return;
    const useStaged = staged.length > 0;
    const sourceFiles = useStaged ? staged : changed;
    if (sourceFiles.length === 0) return;

    const seq = ++commitGenSeqRef.current;
    setGeneratingCommit(true);
    setError(null);
    try {
      const files = sourceFiles.map((file) => ({ path: file.path, label: fileChangeLabel(file, useStaged) }));
      const diffs: { path: string; diff: string }[] = [];
      let total = 0;
      for (const file of sourceFiles.slice(0, MAX_DIFF_FILES)) {
        if (total >= MAX_DIFF_CHARS) break;
        try {
          const raw = (await backend.gitDiff(target.project.path, target.cwd, file.path, useStaged)).trim();
          if (!raw) continue;
          const remain = Math.min(MAX_FILE_DIFF_CHARS, MAX_DIFF_CHARS - total);
          const snippet = raw.length > remain ? `${raw.slice(0, remain)}\n...（已截断）` : raw;
          diffs.push({ path: file.path, diff: snippet });
          total += snippet.length;
        } catch {
          /* Ignore unreadable or binary diffs and keep collecting others. */
        }
      }
      if (seq !== commitGenSeqRef.current) return;
      const scope = useStaged ? `已暂存变更（${sourceFiles.length} 个文件）` : `工作区改动（${sourceFiles.length} 个文件）`;
      const result = await backend.aiComplete(defaultAi, buildCommitPrompt(files, diffs, scope));
      if (seq !== commitGenSeqRef.current) return;
      setMessage(result.trim());
    } catch (reason) {
      if (seq !== commitGenSeqRef.current) return;
      setError(`AI 生成提交说明失败：${String(reason)}`);
    } finally {
      if (seq === commitGenSeqRef.current) setGeneratingCommit(false);
    }
  };

  const run = async (action: () => Promise<GitRepoStatus>, nextRemote?: GitRemote) => {
    if (!target) return;
    setBusy(true);
    setRemote(nextRemote ?? null);
    setError(null);
    try {
      const next = await action();
      setStatuses((prev) => ({ ...prev, [repoKey(next.project, next.cwd)]: next }));
      await loadSide();
    } catch (reason) {
      setError(String(reason));
      try {
        const list = await backend.gitOverview(targets.map((item) => ({ project: item.project.path, cwd: item.cwd })));
        setStatuses(Object.fromEntries(list.map((item) => [repoKey(item.project, item.cwd), item])));
      } catch {
        /* Keep the Git error. Status refresh is only to show a pull that already finished. */
      }
    } finally {
      setRemote(null);
      setBusy(false);
    }
  };

  const submitBranch = async () => {
    if (!target || busy || !branchName.trim() || !branchBase) return;
    setBusy(true);
    setBranchError(null);
    try {
      const next = await backend.gitCreateBranch(target.project.path, target.cwd, branchName.trim(), branchBase);
      setStatuses((prev) => ({ ...prev, [repoKey(next.project, next.cwd)]: next }));
      setBranchName("");
      setBranchBase("");
      setCreatingBranch(false);
      await loadSide();
    } catch (reason) {
      setBranchError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const submitDelete = async () => {
    if (!target || busy || !deleteTarget) return;
    setBusy(true);
    setDeleteError(null);
    try {
      const next = await backend.gitDeleteBranch(target.project.path, target.cwd, deleteTarget);
      setStatuses((prev) => ({ ...prev, [repoKey(next.project, next.cwd)]: next }));
      setDeleteTarget("");
      setConfirmDelete(false);
      setDeletingBranch(false);
      await loadSide();
    } catch (reason) {
      setConfirmDelete(false);
      setDeleteError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const showDiff = async (title: string, load: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      setPreview({ title, text: await load() });
    } catch (reason) {
      setPreview(null);
      setPicked(null);
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  };

  const staged = status?.files.filter((file) => file.staged) ?? [];
  const changed = status?.files.filter((file) => file.untracked || file.unstaged) ?? [];
  const locked = busy || loading;

  return (
    <section
      className={cx("git-workspace", leaving && "is-leaving", sideCollapsed && "is-side-collapsed")}
      aria-label="Git 管理"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) onSlideEnd?.();
      }}
    >
      <aside className="git-side">
        <div className="git-side-head">
          <strong>项目</strong>
          <IconButton
            label={loading ? "刷新中…" : "刷新"}
            icon={<RefreshCw size={16} className={loading ? "spinning" : undefined} />}
            disabled={locked}
            onClick={() => void refresh()}
          />
        </div>
        {!listed && targets.length > 0 && <p className="git-empty">读取中…</p>}
        {listed && visible.length === 0 && <p className="git-empty">{targets.length === 0 ? "还没有保存的项目" : "没有 Git 项目"}</p>}
        {visible.map((item) => {
          const itemKey = repoKey(item.project.path, item.cwd);
          const itemStatus = statuses[itemKey];
          return (
            <button
              key={itemKey}
              type="button"
              className={itemKey === key ? "git-project is-active" : "git-project"}
              onClick={() => setSelected(itemKey)}
            >
              <strong>{item.project.name}</strong>
              {item.worktree && <em title={item.cwd}>{folderName(item.cwd)}</em>}
              <span>
                {itemStatus?.ok
                  ? `${itemStatus.detached ? "分离 " : ""}${itemStatus.branch} · ${itemStatus.dirty ? `${itemStatus.dirty} 个改动` : "干净"}`
                  : (itemStatus?.error ?? "读取中…")}
              </span>
            </button>
          );
        })}
      </aside>
      <div className="git-main">
        <header className="git-toolbar">
          <div className="git-toolbar-title">
            <div className="git-toolbar-name">
              <IconButton
                label={sideCollapsed ? "展开项目" : "折叠项目"}
                icon={sideCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
                onClick={() => setSideCollapsed((collapsed) => !collapsed)}
              />
              <strong>{target ? target.project.name : "Git 管理"}</strong>
            </div>
          </div>
          {remote ? (
            <span className="git-toolbar-sync is-busy" role="status">
              <RefreshCw size={14} className="spinning" />
              {REMOTE_BUSY[remote]}
            </span>
          ) : status?.ok ? (
            <span className="git-toolbar-sync">{syncLabel(status)}</span>
          ) : null}
          {status?.ok && target && (
            <div className="git-toolbar-actions">
              <Select
                label="分支"
                variant="default"
                value={status.branch}
                options={status.branches.map((branch) => ({
                  value: branch,
                  label: branch,
                  disabled: status.dirty > 0 && branch !== status.branch,
                }))}
                onChange={(branch) => {
                  if (branch === status.branch || status.dirty > 0) return;
                  void run(() => backend.gitCheckout(target.project.path, target.cwd, branch));
                }}
              />
              <IconButton
                label="新建分支"
                disabled={locked}
                icon={<GitBranchPlus size={16} />}
                onClick={() => {
                  setBranchError(null);
                  setDeletingBranch(false);
                  setBranchBase(status.branches.includes(status.branch) ? status.branch : (status.branches[0] ?? ""));
                  setCreatingBranch(true);
                }}
              />
              <IconButton
                label="删除分支"
                disabled={locked}
                icon={<Trash2 size={16} />}
                onClick={() => {
                  setDeleteError(null);
                  setCreatingBranch(false);
                  setDeleteTarget("");
                  setConfirmDelete(false);
                  setDeletingBranch(true);
                }}
              />
              <IconButton
                label={remote === "fetch" ? REMOTE_BUSY.fetch : "获取"}
                disabled={locked}
                aria-busy={remote === "fetch"}
                icon={remote === "fetch" ? <RefreshCw size={16} className="spinning" /> : <CloudDownload size={16} />}
                onClick={() => void run(() => backend.gitFetch(target.project.path, target.cwd), "fetch")}
              />
              <IconButton
                label={remote === "pull" ? REMOTE_BUSY.pull : "拉取"}
                disabled={locked}
                aria-busy={remote === "pull"}
                icon={remote === "pull" ? <RefreshCw size={16} className="spinning" /> : <ArrowDownToLine size={16} />}
                onClick={() => void run(() => backend.gitPull(target.project.path, target.cwd), "pull")}
              />
              <IconButton
                label={remote === "push" ? REMOTE_BUSY.push : "推送"}
                disabled={locked}
                aria-busy={remote === "push"}
                icon={remote === "push" ? <RefreshCw size={16} className="spinning" /> : <ArrowUpFromLine size={16} />}
                onClick={() => void run(() => backend.gitPush(target.project.path, target.cwd), "push")}
              />
              <IconButton
                label={remote === "sync" ? REMOTE_BUSY.sync : "同步"}
                disabled={locked}
                aria-busy={remote === "sync"}
                icon={<RefreshCw size={16} className={remote === "sync" ? "spinning" : undefined} />}
                onClick={() =>
                  void run(async () => {
                    await backend.gitPull(target.project.path, target.cwd);
                    return backend.gitPush(target.project.path, target.cwd);
                  }, "sync")
                }
              />
            </div>
          )}
          <IconButton label="返回面板" icon={<ArrowLeft size={16} />} onClick={onClose} />
        </header>
        {status?.ok && status.dirty > 0 && <p className="git-hint git-banner">工作区有未提交改动时不能切换分支。拉取只接受快进。</p>}
        {error && <p className="git-error git-banner">{error}</p>}
        {status && !status.ok && <p className="git-error git-banner">{status.error}</p>}
        <div className="git-tabs" role="tablist">
          {(
            [
              ["changes", `变更${status?.dirty ? ` ${status.dirty}` : ""}`],
              ["history", "历史"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-active" : undefined} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="git-split">
          <div className="git-scroll">
            {tab === "changes" && (
              <div className="git-change-list">
                <ChangeGroup
                  title="已暂存"
                  files={staged}
                  staged
                  picked={picked}
                  disabled={locked}
                  action="全部取消暂存"
                  onAction={() => target && void run(() => backend.gitUnstage(target.project.path, target.cwd, staged.map((file) => file.path)))}
                  onOpen={(file) => {
                    if (!target) return;
                    setPicked(`s:${file.path}`);
                    void showDiff(file.path, () => backend.gitDiff(target.project.path, target.cwd, file.path, true));
                  }}
                  onToggle={(file) => target && void run(() => backend.gitUnstage(target.project.path, target.cwd, [file.path]))}
                  toggleLabel="取消暂存"
                  onDiscard={(file) => setDiscard({ paths: [file.path], staged: true, label: file.path })}
                />
                <ChangeGroup
                  title="改动"
                  files={changed}
                  staged={false}
                  picked={picked}
                  disabled={locked}
                  action="全部暂存"
                  onAction={() => target && void run(() => backend.gitStage(target.project.path, target.cwd, changed.map((file) => file.path)))}
                  onOpen={(file) => {
                    if (!target) return;
                    setPicked(`u:${file.path}`);
                    void showDiff(file.path, () => backend.gitDiff(target.project.path, target.cwd, file.path, false));
                  }}
                  onToggle={(file) => target && void run(() => backend.gitStage(target.project.path, target.cwd, [file.path]))}
                  toggleLabel="暂存"
                  onDiscard={(file) => setDiscard({ paths: [file.path], staged: false, label: file.path })}
                />
                {status?.ok && status.dirty === 0 && <p className="git-empty">没有未提交的改动。</p>}
              </div>
            )}
            {tab === "history" &&
              commits.map((commit) => (
                <button
                  key={commit.hash}
                  type="button"
                  className={picked === commit.hash ? "git-commit is-active" : "git-commit"}
                  onClick={() => {
                    if (!target) return;
                    setPicked(commit.hash);
                    void showDiff(commit.subject || commit.short, () => backend.gitCommitDiff(target.project.path, target.cwd, commit.hash));
                  }}
                >
                  <strong>{commit.subject || "（无说明）"}</strong>
                  <span className="git-commit-meta">
                    <span className="git-commit-hash">{commit.short}</span>
                    <span className="git-commit-author">{commit.author}</span>
                    <span className="git-commit-time">{formatTime(commit.time)}</span>
                  </span>
                </button>
              ))}
            {tab === "history" && commits.length === 0 && <p className="git-empty">还没有提交。</p>}
          </div>
          <div className="git-preview">
            {preview && tab === "history" && (
              <div className="git-preview-title" title={preview.title}>{preview.title}</div>
            )}
            {preview && target && (
              <DiffView collapsible defaultExpanded={tab === "changes"} text={preview.text} basePath={target.cwd} />
            )}
            {!preview && <p className="git-empty">选择左侧的改动或提交查看差异。</p>}
          </div>
        </div>
        {tab === "changes" && target && status?.ok && (
          <footer className="git-commit-bar">
            <Textarea
              rows={2}
              maxHeight={120}
              placeholder="提交说明"
              value={message}
              disabled={locked || generatingCommit}
              onChange={(event) => setMessage(event.target.value)}
            />
            <div className="git-commit-actions">
              <Button
                className="git-ai-btn"
                size="sm"
                title={
                  generatingCommit
                    ? "正在生成提交说明…"
                    : defaultAi
                      ? `使用 ${AGENTS[defaultAi].name} 生成中文提交说明`
                      : "未检测到可用 AI（请前往设置 → AI）"
                }
                disabled={locked || generatingCommit || !defaultAi || (staged.length === 0 && changed.length === 0)}
                icon={generatingCommit ? <Indicator variant="loading" /> : <Sparkles size={13} />}
                onClick={() => void generateCommitMessage()}
              >
                {generatingCommit ? "生成中…" : "AI 生成"}
              </Button>
              <div className="git-commit-actions-row">
                <Button
                  className="git-commit-submit"
                  variant="primary"
                  size="sm"
                  title="提交已暂存"
                  disabled={locked || generatingCommit || staged.length === 0 || !message.trim()}
                  icon={<Check size={14} />}
                  onClick={() =>
                    void run(async () => {
                      const next = await backend.gitCommit(target.project.path, target.cwd, message);
                      setMessage("");
                      setSyncReady(true);
                      return next;
                    })
                  }
                >
                  提交
                </Button>
                <IconButton
                  className="git-sync-btn"
                  label={remote === "sync" ? REMOTE_BUSY.sync : "同步"}
                  disabled={locked || generatingCommit || !syncReady}
                  aria-busy={remote === "sync"}
                  icon={<RefreshCw size={14} className={remote === "sync" ? "spinning" : undefined} />}
                  onClick={() =>
                    void run(async () => {
                      await backend.gitPull(target.project.path, target.cwd);
                      return backend.gitPush(target.project.path, target.cwd);
                    }, "sync")
                  }
                />
              </div>
            </div>
          </footer>
        )}
      </div>
      <Dialog
        open={creatingBranch}
        title="新建分支"
        onClose={() => {
          if (busy) return;
          setCreatingBranch(false);
          setBranchName("");
          setBranchBase("");
          setBranchError(null);
        }}
        footer={
          <>
            <Button
              disabled={busy}
              onClick={() => {
                setCreatingBranch(false);
                setBranchName("");
                setBranchBase("");
                setBranchError(null);
              }}
            >
              取消
            </Button>
            <Button variant="primary" disabled={busy || !branchName.trim() || !branchBase} onClick={() => void submitBranch()}>
              创建
            </Button>
          </>
        }
      >
        <div className="git-branch-form">
          <p className="git-branch-hint">创建后会切换到新分支。</p>
          <div className="git-branch-field">
            <span>起始分支</span>
            <div className="git-branch-list" role="listbox" aria-label="起始分支">
              {(status?.branches ?? []).map((branch) => {
                const blocked = (status?.dirty ?? 0) > 0 && branch !== status?.branch;
                return (
                  <button
                    key={branch}
                    type="button"
                    role="option"
                    aria-selected={branch === branchBase}
                    disabled={busy || blocked}
                    className={branch === branchBase ? "git-branch-option is-active" : "git-branch-option"}
                    onClick={() => setBranchBase(branch)}
                  >
                    <GitBranch size={14} />
                    <span>{branch}</span>
                    {branch === status?.branch && <em>当前</em>}
                    {branch === branchBase && <Check size={14} />}
                  </button>
                );
              })}
            </div>
            {(status?.dirty ?? 0) > 0 && <p className="git-branch-hint">工作区有未提交改动时，只能从当前分支创建。</p>}
          </div>
          <div className="git-branch-field">
            <span>新分支名</span>
            <Input
            value={branchName}
            placeholder="分支名"
            aria-label="新分支名"
            disabled={busy}
            onChange={(event) => setBranchName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              void submitBranch();
            }}
            />
          </div>
          {branchError && <p className="git-branch-error">{branchError}</p>}
        </div>
      </Dialog>
      <Dialog
        open={deletingBranch}
        title="删除分支"
        onClose={() => {
          if (busy) return;
          setDeletingBranch(false);
          setDeleteTarget("");
          setConfirmDelete(false);
          setDeleteError(null);
        }}
        footer={
          <>
            <Button
              disabled={busy}
              onClick={() => {
                setDeletingBranch(false);
                setDeleteTarget("");
                setConfirmDelete(false);
                setDeleteError(null);
              }}
            >
              取消
            </Button>
            <Button variant="primary" disabled={busy || !deleteTarget} onClick={() => setConfirmDelete(true)}>
              删除
            </Button>
          </>
        }
      >
        <div className="git-branch-form">
          <p className="git-branch-hint">只删除本地分支。未合并的分支不会被删除。</p>
          <div className="git-branch-field">
            <span>要删除的分支</span>
            <div className="git-branch-list" role="listbox" aria-label="要删除的分支">
              {(status?.branches ?? []).map((branch) => {
                const current = !status?.detached && branch === status?.branch;
                return (
                  <button
                    key={branch}
                    type="button"
                    role="option"
                    aria-selected={branch === deleteTarget}
                    disabled={busy || current}
                    className={branch === deleteTarget ? "git-branch-option is-active" : "git-branch-option"}
                    onClick={() => setDeleteTarget(branch)}
                  >
                    <GitBranch size={14} />
                    <span>{branch}</span>
                    {current && <em>当前</em>}
                    {branch === deleteTarget && <Check size={14} />}
                  </button>
                );
              })}
            </div>
            <p className="git-branch-hint">当前分支不能删除。请先切换到其他分支。</p>
          </div>
          {deleteError && <p className="git-branch-error">{deleteError}</p>}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        title="删除分支"
        confirmLabel="删除"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void submitDelete()}
      >
        删除本地分支 {deleteTarget}？只会删除已经合并进当前历史的分支。
      </ConfirmDialog>
      <ConfirmDialog
        open={discard != null}
        title="丢弃改动"
        confirmLabel="丢弃"
        onCancel={() => setDiscard(null)}
        onConfirm={() => {
          const pending = discard;
          setDiscard(null);
          if (!pending || !target) return;
          void run(() => backend.gitDiscard(target.project.path, target.cwd, pending.paths, pending.staged));
        }}
      >
        丢弃后不能从这里恢复：{discard?.label}
      </ConfirmDialog>
    </section>
  );
}

function ChangeGroup({
  title,
  files,
  staged,
  picked,
  disabled,
  action,
  onAction,
  onOpen,
  onToggle,
  toggleLabel,
  onDiscard,
}: {
  title: string;
  files: GitFile[];
  staged: boolean;
  picked: string | null;
  disabled: boolean;
  action: string;
  onAction: () => void;
  onOpen: (file: GitFile) => void;
  onToggle: (file: GitFile) => void;
  toggleLabel: string;
  onDiscard: (file: GitFile) => void;
}) {
  if (files.length === 0) return null;
  return (
    <div className="git-files">
      <div className="git-files-head">
        <span>{title}</span>
        <IconButton
          label={action}
          size="sm"
          disabled={disabled}
          icon={staged ? <Minus size={14} /> : <Plus size={14} />}
          onClick={onAction}
        />
      </div>
      {files.map((file) => (
        <div key={`${staged ? "s" : "u"}:${file.path}`} className={picked === `${staged ? "s" : "u"}:${file.path}` ? "git-file is-active" : "git-file"}>
          <button type="button" className="git-file-path" disabled={disabled} title={file.origPath ? `${file.origPath} → ${file.path}` : file.path} onClick={() => onOpen(file)}>
            <span>{fileMark(file, staged)}</span>
            <em>{file.path}</em>
          </button>
          <IconButton
            label={toggleLabel}
            size="sm"
            disabled={disabled}
            icon={staged ? <Minus size={14} /> : <Plus size={14} />}
            onClick={() => onToggle(file)}
          />
          <IconButton label="丢弃" size="sm" disabled={disabled} icon={<Undo2 size={14} />} onClick={() => onDiscard(file)} />
        </div>
      ))}
    </div>
  );
}
