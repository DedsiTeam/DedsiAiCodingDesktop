import { useRef, useState } from "react";
import { ChevronDown, GitBranch, Monitor, Plus } from "lucide-react";
import { projectName, sessionCwd } from "../agents";
import { backend, type WorktreeInfo } from "../backend";
import { useWorktree } from "../pane/useWorktree";
import { useStore } from "../store";
import type { Session } from "../types";
import { Button, Dialog, Dropdown, Indicator, type DropdownEntry } from "../ui";

type Props = { paneId: string; session: Session };

export function DraftWorktree({ paneId, session, busy, setBusy }: Props & {
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [trees, setTrees] = useState<WorktreeInfo["trees"]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const cwd = sessionCwd(session);
  const local = cwd === session.projectPath;
  const current = trees.find((t) => t.path === cwd);

  const refresh = async () => {
    const id = ++request.current;
    setLoading(true);
    setError("");
    try {
      const info = await backend.worktreeInfo(session.projectPath);
      if (id === request.current) setTrees(info.trees);
    } catch (e) {
      if (id === request.current) {
        setTrees([]);
        setError(String(e));
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  };

  const select = async (path: string | null) => {
    setBusy(true);
    try {
      await useStore.getState().setDraftWorktree(paneId, session.id, path);
    } catch (e) {
      useStore.getState().setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const items: DropdownEntry[] = [
    {
      key: "local", label: "本地", description: session.projectPath, checked: local,
      icon: <Monitor size={14} />, onSelect: () => void select(null),
    },
    "separator",
    {
      key: "new", label: "新建 Worktree", icon: <Plus size={14} />,
      description: error ? "无法读取 Git 仓库，点击查看详情" : "从当前提交或指定分支创建",
      onSelect: () => setCreating(true),
    },
  ];
  if (!loading) {
    for (const t of trees) {
      items.push({
        key: t.path, label: t.branch, description: t.path, checked: t.path === cwd,
        icon: <GitBranch size={14} />, onSelect: () => void select(t.path),
      });
    }
  }

  return (
    <>
      <Dropdown
        label={loading ? "正在读取工作树…" : "新会话工作目录"}
        placement="top"
        align="end"
        width={300}
        className="draft-tree"
        items={items}
        trigger={(props) => (
          <Button
            {...props}
            size="sm"
            variant="ghost"
            disabled={busy}
            icon={busy ? <Indicator variant="loading" /> : local ? <Monitor size={13} /> : <GitBranch size={13} />}
            suffix={<ChevronDown size={12} />}
            title={`设置会话工作目录 · ${cwd}`}
            onClick={() => {
              if (!props["aria-expanded"]) void refresh();
              props.onClick();
            }}
          >
            {local ? "本地" : current?.branch ?? projectName(cwd)}
          </Button>
        )}
      />
      {creating && <CreateDialog paneId={paneId} session={session} onClose={() => setCreating(false)} />}
    </>
  );
}

function CreateDialog({ paneId, session, onClose }: Props & { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { fields, tree, canOpen, resolve } = useWorktree(session.projectPath, null, busy, setError, true);

  const apply = async () => {
    if (!canOpen || busy) return;
    setBusy(true);
    setError(null);
    try {
      const path = await resolve();
      await useStore.getState().setDraftWorktree(paneId, session.id, path);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="新建 Worktree"
      width={420}
      onClose={() => { if (!busy) onClose(); }}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>取消</Button>
          <Button variant="primary" disabled={busy || !canOpen} onClick={apply}
            icon={busy ? <Indicator variant="loading" /> : undefined}>
            {tree ? "使用已创建的工作树" : "创建并使用"}
          </Button>
        </>
      }
    >
      <p className="draft-tree-note">{session.projectPath}</p>
      {fields}
      {error && <p role="alert" className="setup-error">{error}</p>}
      <p className="draft-tree-note">面板将显示所选目录的会话。发送首条消息后，当前会话的工作目录将固定。</p>
    </Dialog>
  );
}
