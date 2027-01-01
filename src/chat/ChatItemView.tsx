import { memo, useState } from "react";
import {
  Brain,
  Check,
  Circle,
  CircleCheck,
  CircleDot,
  FileText,
  FileDown,
  ListPlus,
  ListChecks,
  PencilLine,
  Search,
  ShieldAlert,
  Terminal,
  Undo2,
  Wrench,
  X,
} from "lucide-react";
import { TodoEditorDialog } from "../todos/TodoDialogs";
import { messageFilename, messageTitle } from "./messageActions";
import { backend } from "../backend";
import { sessionCwd } from "../agents";
import { useStore } from "../store";
import type { ChatItem, PermissionOption } from "../types";
import { resolveLocalPath } from "../paths";
import { Button, CodeBlock, Collapsible, CopyButton, DiffView, IconButton, Indicator, Markdown, PreviewImage, Surface, cx, parseDiff } from "../ui";
import { PlanApprovalCard, QuestionCard } from "./Interaction";

const TOOL_ICON = { read: FileText, edit: PencilLine, run: Terminal, search: Search, other: Wrench };

const OPTION: Record<string, { label: string; done: string; variant: "primary" | "default" | "ghost" }> = {
  allow_once: { label: "允许", done: "已允许", variant: "primary" },
  allow_always: { label: "始终允许", done: "已始终允许", variant: "default" },
  reject_once: { label: "拒绝", done: "已拒绝", variant: "ghost" },
  reject_always: { label: "始终拒绝", done: "已始终拒绝", variant: "ghost" },
};

function describe(o: PermissionOption, all: PermissionOption[]) {
  const known = OPTION[o.kind];
  const unique = all.filter((x) => x.kind === o.kind).length === 1;
  if (known && unique) {
    if (o.kind === "allow_always" && /session/i.test(o.id + o.name)) {
      return { ...known, label: "本会话允许", done: "本会话已允许" };
    }
    return known;
  }
  return { label: o.name, done: o.name, variant: known?.variant ?? ("default" as const) };
}

const ORDER = Object.keys(OPTION);
const rank = (o: PermissionOption) => (ORDER.includes(o.kind) ? ORDER.indexOf(o.kind) : ORDER.length);

const openLink = (href: string) => {
  const task = /^(https?|file):\/\//i.test(href) ? backend.openLink(href) : backend.openPath(href);
  void task.catch((e) => useStore.getState().setError(String(e)));
};

function PathTitle({ path, basePath }: { path: string; basePath?: string | null }) {
  const resolved = resolveLocalPath(path, basePath);
  if (!resolved) return path;
  return (
    <button
      type="button"
      className="path-link"
      title={resolved}
      onClick={(e) => {
        e.stopPropagation();
        openLink(resolved);
      }}
    >
      {path}
    </button>
  );
}

function MessageActions({ text, assistant = false }: { text: string; assistant?: boolean }) {
  const [creating, setCreating] = useState(false);
  const saveMarkdown = async () => {
    try {
      const path = await backend.saveFile("保存消息为 Markdown", messageFilename(text), "Markdown", ["md"]);
      if (path) await backend.writeTextFile(path, text);
    } catch (error) {
      useStore.getState().setError(String(error));
    }
  };
  return (
    <>
      <CopyButton label={assistant ? "复制回复" : "复制消息"} text={text} />
      <IconButton size="sm" label="转为待办" icon={<ListPlus size={14} />} onClick={() => setCreating(true)} />
      <IconButton size="sm" label="保存为 Markdown" icon={<FileDown size={14} />} onClick={saveMarkdown} />
      {creating && (
        <TodoEditorDialog
          item={null}
          initialMessage={{ title: messageTitle(text), text }}
          onClose={() => setCreating(false)}
          onSave={backend.todoCreate}
        />
      )}
    </>
  );
}

export const ChatItemView = memo(function ChatItemView({
  item,
  sessionId,
  onRecall,
  recallLabel,
  recalling,
}: {
  item: ChatItem;
  sessionId: string;
  onRecall?: (item: Extract<ChatItem, { kind: "user" }>) => void;
  recallLabel?: string;
  recalling?: boolean;
}) {
  const projectPath = useStore((s) => {
    const session = s.sessions[sessionId];
    return session ? sessionCwd(session) : undefined;
  });
  switch (item.kind) {
    case "user":
      return (
        <div className="msg-user" data-msg-id={item.id}>
          {item.images.length > 0 && (
            <div className="msg-images">
              {item.images.map((src, i) => (
                <PreviewImage key={i} src={src} alt="附件图片" />
              ))}
            </div>
          )}
          {item.text && (
            <div className="bubble">
              <Markdown basePath={projectPath} onLink={openLink}>
                {item.text}
              </Markdown>
            </div>
          )}
          {(onRecall || item.text.trim()) && (
            <div className="msg-actions-user">
              {onRecall && (
                <IconButton
                  size="sm"
                  label={recallLabel ?? "撤回并重新编辑"}
                  icon={<Undo2 size={13} />}
                  disabled={recalling}
                  onClick={() => onRecall(item)}
                />
              )}
              {item.text.trim() && <MessageActions text={item.text} />}
            </div>
          )}
        </div>
      );
    case "generatedImage":
      return <PreviewImage className="generated-image" src={item.src} alt="生成的图片" />;
    case "assistant":
      return (
        <div className="msg-assistant-block">
          <Markdown className={cx("msg-assistant", item.streaming && "streaming")} basePath={projectPath} onLink={openLink}>
            {item.text}
          </Markdown>
          {!item.streaming && item.text.trim() && (
            <div className="msg-actions-assistant">
              <MessageActions text={item.text} assistant />
            </div>
          )}
        </div>
      );
    case "thought":
      return (
        <Collapsible icon={<Brain size={13} />} title={item.streaming ? "思考中…" : "思考过程"}>
          <p className="thought">{item.text}</p>
        </Collapsible>
      );
    case "tool": {
      const Icon = TOOL_ICON[item.tool];
      const extra =
        item.status === "running" ? (
          <Indicator variant="loading" />
        ) : item.status === "failed" ? (
          <X size={12} />
        ) : (
          <Check size={12} className="muted" />
        );
      const outputDiff = Boolean(item.output && parseDiff(item.output));
      const inputDiff = Boolean(item.input && parseDiff(item.input));
      return (
        <Collapsible icon={<Icon size={13} />} title={<PathTitle path={item.title} basePath={projectPath} />} extra={extra}>
          <div className="tool-detail">
            {item.input && !outputDiff && (inputDiff ? <DiffView text={item.input} basePath={projectPath} /> : <CodeBlock>{item.input}</CodeBlock>)}
            {item.output && (outputDiff ? <DiffView text={item.output} basePath={projectPath} /> : <CodeBlock>{item.output}</CodeBlock>)}
            {!item.input && !item.output && <span className="muted">暂无详情</span>}
          </div>
        </Collapsible>
      );
    }
    case "plan": {
      const done = item.entries.filter((e) => e.status === "completed").length;
      return (
        <Collapsible
          icon={<ListChecks size={13} />}
          title={`计划 ${done}/${item.entries.length}`}
          defaultOpen={done < item.entries.length}
        >
          <ul className="plan">
            {item.entries.map((e, i) => {
              const Icon = e.status === "completed" ? CircleCheck : e.status === "in_progress" ? CircleDot : Circle;
              return (
                <li key={i} className={e.status}>
                  <Icon size={12} />
                  <span>{e.content}</span>
                </li>
              );
            })}
          </ul>
        </Collapsible>
      );
    }
    case "permission":
      return (
        <Surface variant={item.decision ? "subtle" : "card"} className={cx("permission", item.decision && "resolved")}>
          <div className="permission-head">
            <ShieldAlert size={15} />
            <strong>{item.title}</strong>
            {item.decision && <span className="permission-result">{item.decision}</span>}
          </div>
          {item.detail && <CodeBlock filled>{item.detail}</CodeBlock>}
          {!item.decision && (
            <div className="permission-actions">
              {[...item.options].sort((a, b) => rank(a) - rank(b)).map((o) => {
                const d = describe(o, item.options);
                return (
                  <Button
                    key={o.id}
                    variant={d.variant}
                    size="sm"
                    title={o.name}
                    onClick={() => useStore.getState().decide(sessionId, item.id, o.id, d.done)}
                  >
                    {d.label}
                  </Button>
                );
              })}
            </div>
          )}
        </Surface>
      );
    case "question":
      return <QuestionCard item={item} sessionId={sessionId} />;
    case "planApproval":
      return <PlanApprovalCard item={item} sessionId={sessionId} basePath={projectPath} onLink={openLink} />;
    case "notice":
      return <div className={cx("notice", item.error && "error")}>{item.text}</div>;
  }
});
