import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  ListTodo,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { backend } from "../backend";
import { Button, ConfirmDialog, EmptyState, IconButton, Input, Select, cx } from "../ui";
import { TodoDetailDialog, TodoEditorDialog } from "./TodoDialogs";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  extractImages,
  extractPreview,
  isOverdue,
  type TodoFilter,
  type TodoItem,
  type TodoPriority,
  type TodoStatus,
} from "./types";
import "./TodoWorkspace.css";

interface TodoWorkspaceProps {
  onClose: () => void;
  leaving?: boolean;
  onSlideEnd?: () => void;
  onDispatchTodo?: (item: TodoItem) => void;
}

const FILTER_TABS: { key: TodoFilter; label: string }[] = [
  { key: "pending", label: "未完成" },
  { key: "in_progress", label: "进行中" },
  { key: "todo", label: "待处理" },
  { key: "done", label: "已完成" },
  { key: "all", label: "全部" },
];

export function TodoWorkspace({ onClose, leaving = false, onSlideEnd, onDispatchTodo }: TodoWorkspaceProps) {
  const [items, setItems] = useState<TodoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<TodoFilter>("pending");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ open: boolean; item: TodoItem | null }>({ open: false, item: null });
  const [viewing, setViewing] = useState<TodoItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TodoItem | null>(null);
  const [confirmClearDone, setConfirmClearDone] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await backend.todoList();
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onTodoUpdated = (event: Event) => {
      const updated = (event as CustomEvent<{ todo?: TodoItem }>).detail?.todo;
      if (!updated) return;
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setViewing((prev) => (prev?.id === updated.id ? updated : prev));
    };
    window.addEventListener("todo-updated", onTodoUpdated);
    return () => window.removeEventListener("todo-updated", onTodoUpdated);
  }, []);

  const counts = useMemo(() => {
    const todo = items.filter((i) => i.status === 0).length;
    const inProgress = items.filter((i) => i.status === 1).length;
    const done = items.filter((i) => i.status === 2).length;
    return { todo, inProgress, done, pending: todo + inProgress, all: items.length };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "pending" && item.status === 2) return false;
      if (filter === "todo" && item.status !== 0) return false;
      if (filter === "in_progress" && item.status !== 1) return false;
      if (filter === "done" && item.status !== 2) return false;
      if (priorityFilter !== "all" && String(item.priority) !== priorityFilter) return false;
      if (q) {
        const hay = `${item.title}\n${item.contentText}\n${item.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, filter, priorityFilter, query]);

  const groups = useMemo(() => {
    const sortGroup = (list: TodoItem[]) =>
      [...list].sort((a, b) => {
        if (b.priority !== a.priority) return b.priority - a.priority;
        if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        if (a.dueDate && !b.dueDate) return -1;
        if (!a.dueDate && b.dueDate) return 1;
        return b.id.localeCompare(a.id);
      });

    const result: { key: string; title: string; items: TodoItem[] }[] = [];
    const inProg = sortGroup(filtered.filter((i) => i.status === 1));
    const todo = sortGroup(filtered.filter((i) => i.status === 0));
    const done = sortGroup(filtered.filter((i) => i.status === 2));
    if (inProg.length > 0) result.push({ key: "in_progress", title: `进行中 (${inProg.length})`, items: inProg });
    if (todo.length > 0) result.push({ key: "todo", title: `待处理 (${todo.length})`, items: todo });
    if (done.length > 0) result.push({ key: "done", title: `已完成 (${done.length})`, items: done });
    return result;
  }, [filtered]);

  const handleSave = async (data: {
    id?: string;
    title: string;
    contentHtml: string;
    contentText: string;
    priority: TodoPriority;
    status: TodoStatus;
    dueDate: string | null;
    completedAt?: string | null;
  }) => {
    if (data.id) {
      const updated = await backend.todoUpdate({
        id: data.id,
        title: data.title,
        contentHtml: data.contentHtml,
        contentText: data.contentText,
        priority: data.priority,
        status: data.status,
        dueDate: data.dueDate,
        completedAt: data.completedAt ?? null,
      });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setViewing((prev) => (prev?.id === updated.id ? updated : prev));
      return updated;
    } else {
      const created = await backend.todoCreate({
        title: data.title,
        contentHtml: data.contentHtml,
        contentText: data.contentText,
        priority: data.priority,
        status: data.status,
        dueDate: data.dueDate,
      });
      setItems((prev) => [created, ...prev]);
      return created;
    }
  };

  const handleStatusChange = async (item: TodoItem, status: TodoStatus) => {
    const updated = await backend.todoUpdate({
      id: item.id,
      title: item.title,
      contentHtml: item.contentHtml,
      contentText: item.contentText,
      priority: item.priority,
      status,
      dueDate: item.dueDate,
      completedAt: status === 2 ? item.completedAt : null,
    });
    setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    setViewing((prev) => (prev?.id === updated.id ? updated : prev));
  };

  const handleCycleStatus = (item: TodoItem) => {
    const next: TodoStatus = item.status === 0 ? 1 : item.status === 1 ? 2 : 0;
    void handleStatusChange(item, next);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    await backend.todoDelete(confirmDelete.id);
    setItems((prev) => prev.filter((it) => it.id !== confirmDelete.id));
    if (viewing?.id === confirmDelete.id) setViewing(null);
    setConfirmDelete(null);
  };

  const handleClearDone = async () => {
    await backend.todoDeleteDone();
    setItems((prev) => prev.filter((it) => it.status !== 2));
    if (viewing?.status === 2) setViewing(null);
    setConfirmClearDone(false);
  };

  const copyId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
    } catch {
      // ignore
    }
  };

  return (
    <section
      className={cx("todo-workspace", leaving && "is-leaving")}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onSlideEnd?.();
      }}
    >
      <header className="todo-header">
        <div className="todo-header-left">
          <ListTodo size={18} className="todo-header-icon" />
          <h1 className="todo-title">待办事项</h1>
          <span className="todo-summary">
            未完成 {counts.pending} · 已完成 {counts.done}
          </span>
        </div>

        <div className="todo-header-actions">
          <div className="todo-search">
            <Search size={14} className="todo-search-icon" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索标题、内容或 ID…"
            />
          </div>
          <Select
            label="筛选优先级"
            value={priorityFilter}
            onChange={setPriorityFilter}
            options={[
              { value: "all", label: "全部优先级" },
              { value: "2", label: "高优先级" },
              { value: "1", label: "普通" },
              { value: "0", label: "低优先级" },
            ]}
          />
          {counts.done > 0 && (
            <Button size="sm" onClick={() => setConfirmClearDone(true)}>
              清理已完成 ({counts.done})
            </Button>
          )}
          <Button
            variant="primary"
            icon={<Plus size={14} />}
            onClick={() => setEditing({ open: true, item: null })}
          >
            新建待办
          </Button>
          <IconButton label="关闭待办" icon={<X size={16} />} onClick={onClose} />
        </div>
      </header>

      <div className="todo-filter-bar">
        {FILTER_TABS.map((tab) => {
          const count =
            tab.key === "pending"
              ? counts.pending
              : tab.key === "in_progress"
                ? counts.inProgress
                : tab.key === "todo"
                  ? counts.todo
                  : tab.key === "done"
                    ? counts.done
                    : counts.all;
          return (
            <button
              key={tab.key}
              type="button"
              className={cx("todo-filter-tab", filter === tab.key && "is-active")}
              onClick={() => setFilter(tab.key)}
            >
              <span>{tab.label}</span>
              <span className="todo-filter-count">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="todo-body">
        {loading ? (
          <div className="todo-empty-wrap">加载中…</div>
        ) : groups.length === 0 ? (
          <div className="todo-empty-wrap">
            <EmptyState
              icon={<ListTodo size={32} />}
              title={query.trim() ? "没有匹配的待办" : "暂无待办事项"}
              description={query.trim() ? "试试更换关键词或筛选条件" : "点击右上角「新建待办」开始记录你的工作事项。"}
            >
              {!query.trim() && (
                <Button variant="primary" icon={<Plus size={14} />} onClick={() => setEditing({ open: true, item: null })}>
                  新建待办
                </Button>
              )}
            </EmptyState>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.key} className="todo-group">
              <div className="todo-group-title">{group.title}</div>
              <div className="todo-grid">
                {group.items.map((item) => {
                  const overdue = isOverdue(item);
                  const preview = extractPreview(item.contentText);
                  const thumbs = extractImages(item.contentHtml).slice(0, 3);
                  return (
                    <article
                      key={item.id}
                      className={cx("todo-card", item.status === 2 && "is-done", overdue && "is-overdue")}
                      onClick={() => setViewing(item)}
                    >
                      <div className="todo-card-top">
                        <button
                          type="button"
                          className={cx("todo-status-btn", `status-${item.status}`)}
                          title={`当前：${STATUS_LABEL[item.status]}，点击切换状态`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCycleStatus(item);
                          }}
                        >
                          {item.status === 2 ? (
                            <CheckCircle2 size={16} />
                          ) : item.status === 1 ? (
                            <Clock size={16} />
                          ) : (
                            <Circle size={16} />
                          )}
                        </button>
                        <h3 className="todo-card-title">{item.title}</h3>
                        <div className="todo-card-actions" onClick={(e) => e.stopPropagation()}>
                          {onDispatchTodo && (
                            <IconButton
                              size="sm"
                              label="派发给 AI"
                              icon={<Send size={13} />}
                              onClick={() => onDispatchTodo(item)}
                            />
                          )}
                          <IconButton
                            size="sm"
                            label="编辑"
                            icon={<Pencil size={13} />}
                            onClick={() => setEditing({ open: true, item })}
                          />
                          <IconButton
                            size="sm"
                            label="删除"
                            icon={<Trash2 size={13} />}
                            onClick={() => setConfirmDelete(item)}
                          />
                        </div>
                      </div>

                      {preview && <p className="todo-card-preview">{preview}</p>}

                      {thumbs.length > 0 && (
                        <div className="todo-card-thumbs">
                          {thumbs.map((src, idx) => (
                            <img key={idx} src={src} alt="" className="todo-card-thumb" />
                          ))}
                        </div>
                      )}

                      <div className="todo-card-foot">
                        <span className={`todo-pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
                        <span className={`todo-pill priority-${item.priority}`}>{PRIORITY_LABEL[item.priority]}</span>
                        {item.dueDate && (
                          <span className={cx("todo-pill", overdue && "is-overdue")}>
                            <Calendar size={11} />
                            {item.dueDate}
                          </span>
                        )}
                        <div className="spacer" />
                        <button
                          type="button"
                          className="todo-id-chip"
                          title="复制 ULID"
                          onClick={(e) => {
                            e.stopPropagation();
                            void copyId(item.id);
                          }}
                        >
                          {copiedId === item.id ? <Check size={11} /> : <Copy size={11} />}
                          <span>{item.id}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {editing.open && (
        <TodoEditorDialog
          item={editing.item}
          onClose={() => setEditing({ open: false, item: null })}
          onSave={handleSave}
          onDispatch={onDispatchTodo}
        />
      )}

      {viewing && (
        <TodoDetailDialog
          item={viewing}
          onClose={() => setViewing(null)}
          onEdit={(it) => {
            setViewing(null);
            setEditing({ open: true, item: it });
          }}
          onDelete={(it) => setConfirmDelete(it)}
          onStatusChange={(it, st) => void handleStatusChange(it, st)}
          onDispatch={
            onDispatchTodo
              ? (it) => {
                  setViewing(null);
                  onDispatchTodo(it);
                }
              : undefined
          }
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="确认删除待办？"
        confirmLabel="删除"
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      >
        {confirmDelete ? `将永久删除「${confirmDelete.title}」，删除后无法恢复。` : ""}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmClearDone}
        title="清理全部已完成待办？"
        confirmLabel="全部清理"
        onCancel={() => setConfirmClearDone(false)}
        onConfirm={() => void handleClearDone()}
      >
        将永久删除 {counts.done} 条已完成待办，删除后无法恢复。
      </ConfirmDialog>
    </section>
  );
}
