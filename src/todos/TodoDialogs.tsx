import { useState } from "react";
import { Calendar, Check, Copy, Pencil, Trash2 } from "lucide-react";
import { Button, DatePicker, Dialog, ImagePreview, Input, Select } from "../ui";
import { RichTextEditor } from "./RichTextEditor";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  formatDateTime,
  isOverdue,
  sanitizeTodoHtml,
  type TodoItem,
  type TodoPriority,
  type TodoStatus,
} from "./types";

interface TodoEditorDialogProps {
  item: TodoItem | null;
  onClose: () => void;
  onSave: (data: {
    id?: string;
    title: string;
    contentHtml: string;
    contentText: string;
    priority: TodoPriority;
    status: TodoStatus;
    dueDate: string | null;
    completedAt?: string | null;
  }) => Promise<void>;
}

export function TodoEditorDialog({ item, onClose, onSave }: TodoEditorDialogProps) {
  const [title, setTitle] = useState(item?.title ?? "");
  const [contentHtml, setContentHtml] = useState(item?.contentHtml ?? "");
  const [contentText, setContentText] = useState(item?.contentText ?? "");
  const [priority, setPriority] = useState<TodoPriority>(item?.priority ?? 1);
  const [status, setStatus] = useState<TodoStatus>(item?.status ?? 0);
  const [dueDate, setDueDate] = useState(item?.dueDate ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!title.trim()) {
      setError("请输入待办标题");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        id: item?.id,
        title: title.trim(),
        contentHtml,
        contentText,
        priority,
        status,
        dueDate: dueDate.trim() || null,
        completedAt: item?.completedAt ?? null,
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={item ? "编辑待办" : "新建待办"}
      width={620}
      footer={
        <>
          <Button onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" onClick={handleSubmit} disabled={saving || !title.trim()}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </>
      }
    >
      <div className="todo-form">
        <label className="todo-field">
          <span className="todo-field-label">标题</span>
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="输入待办标题…"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void handleSubmit();
              }
            }}
          />
        </label>

        <div className="todo-form-row">
          <label className="todo-field">
            <span className="todo-field-label">状态</span>
            <Select
              label="状态"
              value={String(status)}
              onChange={(val) => setStatus(Number(val) as TodoStatus)}
              options={[
                { value: "0", label: "待处理" },
                { value: "1", label: "进行中" },
                { value: "2", label: "已完成" },
              ]}
            />
          </label>
          <label className="todo-field">
            <span className="todo-field-label">优先级</span>
            <Select
              label="优先级"
              value={String(priority)}
              onChange={(val) => setPriority(Number(val) as TodoPriority)}
              options={[
                { value: "2", label: "高优先级" },
                { value: "1", label: "普通" },
                { value: "0", label: "低优先级" },
              ]}
            />
          </label>
          <div className="todo-field">
            <span className="todo-field-label">截止日期</span>
            <DatePicker
              label="截止日期"
              value={dueDate}
              onChange={setDueDate}
              placeholder="选择截止日期"
            />
          </div>
        </div>

        <div className="todo-field">
          <span className="todo-field-label">正文（支持富文本与粘贴图片）</span>
          <RichTextEditor
            initialHtml={contentHtml}
            onChange={(html, text) => {
              setContentHtml(html);
              setContentText(text);
            }}
          />
        </div>

        {error && <div className="todo-form-error">{error}</div>}
      </div>
    </Dialog>
  );
}

interface TodoDetailDialogProps {
  item: TodoItem;
  onClose: () => void;
  onEdit: (item: TodoItem) => void;
  onDelete: (item: TodoItem) => void;
  onStatusChange: (item: TodoItem, status: TodoStatus) => void;
}

export function TodoDetailDialog({ item, onClose, onEdit, onDelete, onStatusChange }: TodoDetailDialogProps) {
  const [copied, setCopied] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const overdue = isOverdue(item);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(item.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={item.title}
        width={640}
        footer={
          <div className="todo-detail-footer">
            <Button icon={<Trash2 size={14} />} onClick={() => onDelete(item)}>
              删除
            </Button>
            <div className="spacer" />
            <Button onClick={onClose}>关闭</Button>
            <Button variant="primary" icon={<Pencil size={14} />} onClick={() => onEdit(item)}>
              编辑
            </Button>
          </div>
        }
      >
        <div className="todo-detail">
          <div className="todo-detail-meta">
            <span className={`todo-pill status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
            <span className={`todo-pill priority-${item.priority}`}>优先级：{PRIORITY_LABEL[item.priority]}</span>
            {item.dueDate && (
              <span className={`todo-pill ${overdue ? "is-overdue" : ""}`}>
                <Calendar size={12} />
                {overdue ? `已逾期 ${item.dueDate}` : `截止 ${item.dueDate}`}
              </span>
            )}
            <button type="button" className="todo-id-chip" onClick={copyId} title="点击复制 ULID">
              {copied ? <Check size={12} /> : <Copy size={12} />}
              <span>{item.id}</span>
            </button>
          </div>

          <div className="todo-detail-status-bar">
            <span className="todo-field-label">快捷切换状态：</span>
            {([0, 1, 2] as TodoStatus[]).map((st) => (
              <Button
                key={st}
                size="sm"
                variant={item.status === st ? "primary" : "default"}
                onClick={() => onStatusChange(item, st)}
              >
                {STATUS_LABEL[st]}
              </Button>
            ))}
          </div>

          <div
            className="todo-detail-content"
            onClick={(e) => {
              const target = e.target as HTMLElement;
              if (target.tagName === "IMG") {
                const src = (target as HTMLImageElement).src;
                if (src) setPreviewSrc(src);
              }
            }}
          >
            {item.contentHtml.trim() ? (
              <div dangerouslySetInnerHTML={{ __html: sanitizeTodoHtml(item.contentHtml) }} />
            ) : (
              <div className="todo-detail-empty">暂无详细内容</div>
            )}
          </div>

          <div className="todo-detail-times">
            <span>创建于 {formatDateTime(item.createdAt)}</span>
            {item.completedAt && <span>完成于 {formatDateTime(item.completedAt)}</span>}
          </div>
        </div>
      </Dialog>
      <ImagePreview open={Boolean(previewSrc)} src={previewSrc ?? ""} onClose={() => setPreviewSrc(null)} />
    </>
  );
}
