import { useEffect, useRef, useState } from "react";
import { Calendar, Check, Copy, ListTree, Pencil, Send, Sparkles, Trash2, Undo2 } from "lucide-react";
import { AGENTS } from "../agents";
import { resolveDefaultAi } from "../aiSettings";
import { backend } from "../backend";
import { useStore } from "../store";
import { Button, DatePicker, Dialog, ImagePreview, Indicator, Input, Select } from "../ui";
import { RichTextEditor } from "./RichTextEditor";
import "./TodoWorkspace.css";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  extractImages,
  formatDateTime,
  htmlToPlainText,
  isOverdue,
  sanitizeTodoHtml,
  type TodoItem,
  type TodoPriority,
  type TodoStatus,
} from "./types";

type TodoAiMode = "decompose" | "polish";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInlineMarkdown(escapedLine: string): string {
  return escapedLine
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>");
}

function stripCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n```$/);
  return match ? match[1].trim() : trimmed;
}

function plainTextToSafeHtml(raw: string): string {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: string[] = [];
  let paraLines: string[] = [];

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push(`<${listType}>${listItems.map((item) => `<li>${item}</li>`).join("")}</${listType}>`);
    }
    listType = null;
    listItems = [];
  };

  const flushPara = () => {
    if (paraLines.length > 0) {
      blocks.push(`<p>${paraLines.join("<br>")}</p>`);
      paraLines = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      flushPara();
      continue;
    }

    const headingMatch = line.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      flushPara();
      blocks.push(`<p><strong>${formatInlineMarkdown(escapeHtml(headingMatch[1].trim()))}</strong></p>`);
      continue;
    }

    const ulMatch = line.match(/^(?:[-*•]|\[[ xX]\])\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listType !== "ul") {
        flushList();
        listType = "ul";
      }
      listItems.push(formatInlineMarkdown(escapeHtml(ulMatch[1].trim())));
      continue;
    }

    const olMatch = line.match(/^\d+[.)、]\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listType !== "ol") {
        flushList();
        listType = "ol";
      }
      listItems.push(formatInlineMarkdown(escapeHtml(olMatch[1].trim())));
      continue;
    }

    flushList();
    paraLines.push(formatInlineMarkdown(escapeHtml(line)));
  }

  flushList();
  flushPara();
  return blocks.join("");
}

function aiResultToSafeHtml(raw: string, previousHtml: string): string {
  const cleaned = stripCodeFence(raw);
  const looksLikeHtml = /<(?:ul|ol|li|p|div|br|strong|b|code|pre|blockquote)\b[^>]*>/i.test(cleaned);
  let html = sanitizeTodoHtml(looksLikeHtml ? cleaned : plainTextToSafeHtml(cleaned));
  const preservedImages = extractImages(previousHtml);
  if (preservedImages.length > 0) {
    const imgBlock = preservedImages.map((src) => `<p><img src="${src}" alt="图片"></p>`).join("");
    html = sanitizeTodoHtml(html ? `${html}${imgBlock}` : imgBlock);
  }
  return html;
}

function buildTodoAiPrompt(mode: TodoAiMode, title: string, contentText: string): string {
  const contextParts: string[] = [];
  if (title.trim()) contextParts.push(`待办标题：${title.trim()}`);
  if (contentText.trim()) contextParts.push(`当前内容：\n${contentText.trim()}`);

  if (mode === "decompose") {
    return [
      "你是一名资深研发工程师。请根据下面的待办事项，将其拆解为清晰、可执行的研发步骤与验收要点。",
      "要求：",
      "1. 保持与输入相同的语言（中文输入则输出中文）。",
      "2. 结构包含「执行步骤」（使用有序列表）与「验收要点」（使用无序列表），条目简洁具体。",
      "3. 直接输出正文内容，不要包含开场白、结束语或 Markdown 代码块包裹。",
      "4. 不要调用任何工具，也不要读取任何本地文件。",
      "",
      ...contextParts,
    ].join("\n");
  }

  return [
    "你是一名资深研发工程师。请将下面的待办事项润色整理为更清晰、具体、无歧义的研发任务描述。",
    "要求：",
    "1. 保持与输入相同的语言（中文输入则输出中文）。",
    "2. 保留原有核心意图，适当补充背景目标、关键改动点与注意事项，语言精炼专业。",
    "3. 直接输出润色后的正文内容，不要包含开场白、结束语或 Markdown 代码块包裹。",
    "4. 不要调用任何工具，也不要读取任何本地文件。",
    "",
    ...contextParts,
  ].join("\n");
}

interface TodoEditorDialogProps {
  initialMessage?: { title: string; text: string };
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
  }) => Promise<TodoItem | void>;
  onDispatch?: (item: TodoItem) => void;
}

export function TodoEditorDialog({ item, initialMessage, onClose, onSave, onDispatch }: TodoEditorDialogProps) {
  const available = useStore((s) => s.available);
  const defaultAi = resolveDefaultAi(available);

  const [title, setTitle] = useState(item?.title ?? initialMessage?.title ?? "");
  const [contentHtml, setContentHtml] = useState(() => item?.contentHtml ?? plainTextToSafeHtml(initialMessage?.text ?? ""));
  const [contentText, setContentText] = useState(item?.contentText ?? initialMessage?.text ?? "");
  const [priority, setPriority] = useState<TodoPriority>(item?.priority ?? 1);
  const [status, setStatus] = useState<TodoStatus>(item?.status ?? 0);
  const [dueDate, setDueDate] = useState(item?.dueDate ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editorKey, setEditorKey] = useState(0);
  const [aiMode, setAiMode] = useState<TodoAiMode | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [prevSnapshot, setPrevSnapshot] = useState<{ html: string; text: string } | null>(null);
  const aiSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      aiSeqRef.current += 1;
    };
  }, []);

  const handleClose = () => {
    aiSeqRef.current += 1;
    onClose();
  };

  const runAiAssist = async (mode: TodoAiMode) => {
    if (!defaultAi || aiMode !== null || saving) return;
    if (!title.trim() && !contentText.trim()) return;
    const seq = ++aiSeqRef.current;
    setAiMode(mode);
    setAiError(null);
    const snapshot = { html: contentHtml, text: contentText };
    try {
      const result = await backend.aiComplete(defaultAi, buildTodoAiPrompt(mode, title, contentText));
      if (seq !== aiSeqRef.current) return;
      const safeHtml = aiResultToSafeHtml(result, snapshot.html);
      const plainText = htmlToPlainText(safeHtml);
      setPrevSnapshot(snapshot);
      setContentHtml(safeHtml);
      setContentText(plainText);
      setEditorKey((k) => k + 1);
    } catch (e) {
      if (seq !== aiSeqRef.current) return;
      setAiError(`${mode === "decompose" ? "AI 拆解" : "AI 润色"}失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (seq === aiSeqRef.current) setAiMode(null);
    }
  };

  const undoAiAssist = () => {
    if (!prevSnapshot || aiMode !== null) return;
    setContentHtml(prevSnapshot.html);
    setContentText(prevSnapshot.text);
    setPrevSnapshot(null);
    setAiError(null);
    setEditorKey((k) => k + 1);
  };

  const saveTodo = async (): Promise<{ ok: true; saved: TodoItem | null } | { ok: false }> => {
    if (!title.trim()) {
      setError("请输入待办标题");
      return { ok: false };
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await onSave({
        id: item?.id,
        title: title.trim(),
        contentHtml,
        contentText,
        priority,
        status,
        dueDate: dueDate.trim() || null,
        completedAt: item?.completedAt ?? null,
      });
      return { ok: true, saved: saved ?? item };
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return { ok: false };
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    const res = await saveTodo();
    if (res.ok) handleClose();
  };

  const handleSaveAndDispatch = async () => {
    if (!onDispatch) return;
    const res = await saveTodo();
    if (res.ok && res.saved) {
      handleClose();
      onDispatch(res.saved);
    }
  };

  const hasAiInput = Boolean(title.trim() || contentText.trim());

  return (
    <Dialog
      open
      onClose={handleClose}
      title={item ? "编辑待办" : "新建待办"}
      width={620}
      footer={
        <div className="todo-editor-footer">
          {onDispatch && (
            <Button
              icon={<Send size={14} />}
              onClick={() => void handleSaveAndDispatch()}
              disabled={saving || aiMode !== null || !title.trim()}
              title="保存当前待办并派发到对话输入框"
            >
              派发给 AI
            </Button>
          )}
          <div className="spacer" />
          <Button onClick={handleClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" onClick={() => void handleSubmit()} disabled={saving || aiMode !== null || !title.trim()}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </div>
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

        <div className="todo-ai-bar">
          <span className="todo-ai-meta">
            {defaultAi ? `默认 AI：${AGENTS[defaultAi].name}` : "未检测到可用 AI（请前往设置 → AI）"}
          </span>
          <div className="todo-ai-actions">
            {prevSnapshot !== null && aiMode === null && (
              <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} onClick={undoAiAssist}>
                撤销生成
              </Button>
            )}
            <Button
              size="sm"
              icon={aiMode === "decompose" ? <Indicator variant="loading" /> : <ListTree size={13} />}
              disabled={!defaultAi || !hasAiInput || aiMode !== null || saving}
              title={!defaultAi ? "请先在设置 → AI 中确认可用的 AI" : !hasAiInput ? "请先输入标题或内容" : "将待办拆解为结构化执行步骤与验收要点"}
              onClick={() => void runAiAssist("decompose")}
            >
              {aiMode === "decompose" ? "拆解中…" : "AI 拆解"}
            </Button>
            <Button
              size="sm"
              icon={aiMode === "polish" ? <Indicator variant="loading" /> : <Sparkles size={13} />}
              disabled={!defaultAi || !hasAiInput || aiMode !== null || saving}
              title={!defaultAi ? "请先在设置 → AI 中确认可用的 AI" : !hasAiInput ? "请先输入标题或内容" : "将标题和描述润色为更清晰的研发任务描述"}
              onClick={() => void runAiAssist("polish")}
            >
              {aiMode === "polish" ? "润色中…" : "AI 润色"}
            </Button>
          </div>
        </div>

        {aiError && <div className="todo-ai-error">{aiError}</div>}

        <div className="todo-field">
          <span className="todo-field-label">正文（支持富文本与粘贴图片）</span>
          <RichTextEditor
            key={editorKey}
            initialHtml={contentHtml}
            onChange={(html, text) => {
              setContentHtml(html);
              setContentText(text);
              if (aiError) setAiError(null);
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
  onDispatch?: (item: TodoItem) => void;
}

export function TodoDetailDialog({ item, onClose, onEdit, onDelete, onStatusChange, onDispatch }: TodoDetailDialogProps) {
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
            {onDispatch && (
              <Button icon={<Send size={14} />} onClick={() => onDispatch(item)}>
                派发给 AI
              </Button>
            )}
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
