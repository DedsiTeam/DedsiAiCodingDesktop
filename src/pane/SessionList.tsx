import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { StatusDot } from "../components/Agent";
import { paneCwd, sessionsFor, useStore } from "../store";
import type { Pane, Session } from "../types";
import { Button, ConfirmDialog, IconButton, Input, ListItem, ResizeHandle } from "../ui";

function ago(t: number) {
  if (!t) return "—";
  const m = Math.floor((Date.now() - t) / 60_000);
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.floor(h / 24)} 天前`;
}

function SessionRow({ session, selected, onOpen }: { session: Session; selected: boolean; onOpen: () => void }) {
  const { renameSession, deleteSession } = useStore.getState();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  const startRename = () => {
    setDraft(session.title);
    setRenaming(true);
  };
  const commit = () => {
    if (draft.trim() && draft.trim() !== session.title) renameSession(session.id, draft);
    setRenaming(false);
  };

  if (renaming) {
    return (
      <div className="session-editing">
        <Input
          ref={inputRef}
          size="sm"
          aria-label="会话名称"
          value={draft}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      </div>
    );
  }

  return (
    <>
      <ListItem
        className="session-item"
        title={session.title}
        tooltip={session.title}
        description={
          <>
            <StatusDot status={session.status} />
            {ago(session.updatedAt)}
          </>
        }
        selected={selected}
        onClick={onOpen}
        onDoubleClick={startRename}
        actions={
          <>
            <IconButton
              size="sm"
              label={`重命名 ${session.title}`}
              title="重命名"
              icon={<Pencil size={12} />}
              onClick={startRename}
            />
            <IconButton
              size="sm"
              label={`删除 ${session.title}`}
              title="删除"
              icon={<Trash2 size={12} />}
              onClick={() => setDeleting(true)}
            />
          </>
        }
      />
      <ConfirmDialog
        open={deleting}
        title="删除会话"
        confirmLabel="删除"
        onConfirm={() => {
          setDeleting(false);
          void deleteSession(session.id);
        }}
        onCancel={() => setDeleting(false)}
      >
        确定永久删除“<strong>{session.title}</strong>”吗？该会话的本地文件会被一并删除，且无法恢复。
      </ConfirmDialog>
    </>
  );
}

export function SessionList({ pane }: { pane: Pane }) {
  const sessions = useStore((s) => s.sessions);
  const { newSession, openSession, updatePane } = useStore.getState();
  const sidebar = useRef<HTMLElement>(null);
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const body = sidebar.current?.parentElement;
    if (!body) return;
    const measure = () => setAvailable(body.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  const min = 124;
  const max = Math.max(min, Math.min(480, Math.floor(available * 0.5), available - 220));
  const auto = available <= 480 ? min : Math.min(200, Math.round(available * 0.27));
  const width = Math.max(min, Math.min(max, pane.sidebarWidth ?? auto));
  const list = sessionsFor(sessions, pane.agent!, pane.projectPath!, paneCwd(pane));

  return (
    <>
      <aside ref={sidebar} className="session-list" style={{ width }}>
        <Button block icon={<Plus size={14} />} onClick={() => newSession(pane.id)}>
          新建会话
        </Button>
        <div className="session-items">
          {list.map((s) => (
            <SessionRow
              key={s.id}
              session={s}
              selected={s.id === pane.sessionId}
              onOpen={() => openSession(pane.id, s.id)}
            />
          ))}
        </div>
      </aside>
      <ResizeHandle
        label="调整会话列表宽度"
        value={width}
        min={min}
        max={max}
        onChange={(sidebarWidth) => updatePane(pane.id, { sidebarWidth })}
        onReset={() => updatePane(pane.id, { sidebarWidth: undefined })}
      />
    </>
  );
}
