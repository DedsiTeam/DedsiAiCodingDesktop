import { useFileDrop } from "../fileDrop";
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { ArrowUp, Brain, CalendarCheck, Check, CheckCircle2, Cpu, ImagePlus, ListTodo, ShieldCheck, SlidersHorizontal, Square, Undo2, X } from "lucide-react";
import { AGENTS, sessionCwd } from "../agents";
import { backend, type TodoItemRecord } from "../backend";
import { composerDrafts as drafts, useStore } from "../store";
import { PRIORITY_LABEL, STATUS_LABEL, extractImages } from "../todos/types";
import type { Choice, Session } from "../types";
import { IconButton, PreviewImage, Select, Surface, Textarea } from "../ui";
import { DAILY_SUMMARY_PROMPT, fileReferences } from "./messageActions";
import { DraftWorktree } from "./DraftWorktree";
import { PromptPicker } from "./PromptPicker";
import { TodoPicker } from "./TodoPicker";
import { applyMention, mentionParts, parseMention } from "./mention";
import { buildTodoPayload, parseTodoMention, removeTodoMention, sortAndFilterTodos } from "./todoMention";
import {
  agentCommand,
  choicesFor,
  commandList,
  filterChoices,
  filterCommands,
  helpText,
  matchChoice,
  needsChoice,
  parseSlash,
  statusText,
  type SlashEntry,
} from "./slash";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const MAX_IMAGE = 10 * 1024 * 1024;
const sessionLinkedTodos = new Map<string, TodoItemRecord[]>();

const readImage = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const queuedPreview = (text: string, images: string[]) => {
  const trimmed = text.trim();
  if (trimmed) return trimmed.length > 48 ? `${trimmed.slice(0, 48)}…` : trimmed;
  return images.length ? "图片" : "";
};

export function Composer({
  session,
  paneId,
  onSend,
  restoreRef,
}: {
  paneId: string;
  session: Session;
  onSend: (text: string, images: string[]) => void;
  restoreRef?: MutableRefObject<((item: { text: string; images: string[] }) => void) | null>;
}) {
  const { stop, recall, sendQueued, removeQueued, setModel, setMode, setEffort, setPermission, setError } = useStore.getState();
  const agent = AGENTS[session.agent];
  const { config } = session;
  const [switchingTree, setSwitchingTree] = useState(false);
  const [text, setText] = useState(() => drafts.get(session.id)?.text ?? "");
  const [images, setImages] = useState<string[]>(() => drafts.get(session.id)?.images ?? []);
  const [attachedTodos, setAttachedTodos] = useState<TodoItemRecord[]>(() => drafts.get(session.id)?.todos ?? []);
  const [linkedTodos, setLinkedTodos] = useState<TodoItemRecord[]>(() => sessionLinkedTodos.get(session.id) ?? []);
  const [completingTodoIds, setCompletingTodoIds] = useState<Record<string, boolean>>({});
  const [caret, setCaret] = useState(() => (drafts.get(session.id)?.text ?? "").length);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [todoDismissed, setTodoDismissed] = useState(false);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  const [mentionTodos, setMentionTodos] = useState<TodoItemRecord[]>([]);
  useEffect(() => {
    if (text || images.length || attachedTodos.length) drafts.set(session.id, { text, images, todos: attachedTodos });
    else drafts.delete(session.id);
  }, [session.id, text, images, attachedTodos]);

  useEffect(() => {
    setLinkedTodos(sessionLinkedTodos.get(session.id) ?? []);
  }, [session.id]);

  const updateLinkedTodos = useCallback(
    (updater: (cur: TodoItemRecord[]) => TodoItemRecord[]) => {
      const next = updater(sessionLinkedTodos.get(session.id) ?? []);
      if (next.length > 0) sessionLinkedTodos.set(session.id, next);
      else sessionLinkedTodos.delete(session.id);
      setLinkedTodos(next);
    },
    [session.id],
  );
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mentionSeq = useRef(0);
  const todoSeq = useRef(0);

  useEffect(() => {
    const insert = (event: Event) => {
      const detail = (event as CustomEvent<{ paneId: string; text: string }>).detail;
      if (detail.paneId !== paneId) return;
      setText((current) => current ? current + "\n\n" + detail.text : detail.text);
      requestAnimationFrame(() => {
        const field = wrapRef.current?.querySelector("textarea");
        if (!field) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
        setCaret(field.value.length);
      });
    };
    window.addEventListener("terminal-selection", insert);
    return () => window.removeEventListener("terminal-selection", insert);
  }, [paneId]);

  useEffect(() => {
    const onDispatchTodo = (event: Event) => {
      const detail = (event as CustomEvent<{ paneId?: string; todo?: TodoItemRecord }>).detail;
      if (!detail?.todo) return;
      if (detail.paneId && detail.paneId !== paneId) return;
      const incoming = detail.todo;
      setAttachedTodos((cur) =>
        cur.some((item) => item.id === incoming.id)
          ? cur.map((item) => (item.id === incoming.id ? incoming : item))
          : [...cur, incoming],
      );
      requestAnimationFrame(() => {
        const field = wrapRef.current?.querySelector("textarea");
        if (!field) return;
        field.focus();
        field.setSelectionRange(field.value.length, field.value.length);
        setCaret(field.value.length);
      });
    };
    window.addEventListener("dispatch-todo", onDispatchTodo);
    return () => window.removeEventListener("dispatch-todo", onDispatchTodo);
  }, [paneId]);

  const restore = useCallback((item: { text: string; images: string[] }) => {
    setText((current) => [item.text, current].filter(Boolean).join("\n\n"));
    setImages((current) => [...item.images, ...current]);
    requestAnimationFrame(() => {
      const field = wrapRef.current?.querySelector("textarea");
      field?.focus();
      field?.setSelectionRange(item.text.length, item.text.length);
      setCaret(item.text.length);
    });
  }, []);

  useEffect(() => {
    if (!restoreRef) return;
    restoreRef.current = restore;
    return () => {
      if (restoreRef.current === restore) restoreRef.current = null;
    };
  }, [restore, restoreRef]);

  const busy = session.status === "running" || session.status === "waiting";
  const hasDraft = text.trim().length > 0 || images.length > 0 || attachedTodos.length > 0;
  const canSubmit = session.loaded && hasDraft;
  const queued = session.queued ?? [];
  const canSendQueued = session.loaded && !busy && !hasDraft && queued.length > 0;
  const canSend = (canSubmit && !busy) || canSendQueued;

  const slash = images.length || attachedTodos.length ? null : parseSlash(text);
  const commands = useMemo(() => commandList(session), [session]);
  const choiceMode = !!slash && slash.choosing && needsChoice(slash.name);
  const commandMatches = slash && !slash.choosing ? filterCommands(commands, slash.name) : [];
  const choiceMatches = choiceMode ? filterChoices(choicesFor(session, slash.name), slash.argument) : [];
  const menuOpen = !!slash && !dismissed && (choiceMode ? choiceMatches.length > 0 : commandMatches.length > 0);
  const menuSize = choiceMode ? choiceMatches.length : commandMatches.length;
  const mention = menuOpen ? null : parseMention(text, caret);
  const mentionOpen = !!mention && !mentionDismissed && mentionFiles.length > 0;
  const mentionSize = mentionFiles.length;
  const todoMention = menuOpen || mentionOpen ? null : parseTodoMention(text, caret);
  const todoMentionOpen = !!todoMention && !todoDismissed && mentionTodos.length > 0;
  const todoMentionSize = mentionTodos.length;
  const attachedTodoIds = useMemo(() => new Set(attachedTodos.map((t) => t.id)), [attachedTodos]);
  const cwd = sessionCwd(session);

  useEffect(() => {
    setActive(0);
    setDismissed(false);
    setMentionDismissed(false);
    setTodoDismissed(false);
  }, [text]);

  useEffect(() => {
    if (!mention) {
      mentionSeq.current += 1;
      setMentionFiles([]);
      return;
    }
    const seq = ++mentionSeq.current;
    const timer = window.setTimeout(() => {
      void backend
        .listProjectFiles(cwd, mention.query)
        .then((files) => {
          if (seq === mentionSeq.current) setMentionFiles(files);
        })
        .catch(() => {
          if (seq === mentionSeq.current) setMentionFiles([]);
        });
    }, 80);
    return () => {
      window.clearTimeout(timer);
      mentionSeq.current += 1;
    };
  }, [cwd, mention?.query, mention?.start, mention?.end]);

  useEffect(() => {
    if (!todoMention) {
      todoSeq.current += 1;
      setMentionTodos([]);
      return;
    }
    const seq = ++todoSeq.current;
    const timer = window.setTimeout(() => {
      void backend
        .todoList()
        .then((list) => {
          if (seq === todoSeq.current) setMentionTodos(sortAndFilterTodos(list, todoMention.query).slice(0, 20));
        })
        .catch(() => {
          if (seq === todoSeq.current) setMentionTodos([]);
        });
    }, 60);
    return () => {
      window.clearTimeout(timer);
      todoSeq.current += 1;
    };
  }, [todoMention?.query, todoMention?.start, todoMention?.end]);

  useEffect(() => {
    const item = menuRef.current?.querySelector<HTMLElement>("[aria-selected='true']");
    item?.scrollIntoView({ block: "nearest" });
  }, [active, menuOpen, mentionOpen, todoMentionOpen]);

  const addFiles = (files: Iterable<File>) => {
    const list = Array.from(files).filter((f) => f.type.startsWith("image/"));
    const valid = list.filter((f) => IMAGE_TYPES.includes(f.type) && f.size <= MAX_IMAGE);
    if (valid.length < list.length) setError("仅支持 10MB 以内的 PNG、JPEG、GIF、WebP 图片");
    if (!valid.length) return false;
    Promise.all(valid.map(readImage))
      .then((urls) => setImages((cur) => [...cur, ...urls]))
      .catch(() => setError("读取图片失败"));
    return true;
  };

  const clear = () => {
    setText("");
    setImages([]);
    setAttachedTodos([]);
  };

  const toggleTodo = (todo: TodoItemRecord) => {
    setAttachedTodos((cur) =>
      cur.some((item) => item.id === todo.id) ? cur.filter((item) => item.id !== todo.id) : [...cur, todo],
    );
  };

  const markTodoDone = async (todo: TodoItemRecord) => {
    if (todo.status === 2 || completingTodoIds[todo.id]) return;
    setCompletingTodoIds((cur) => ({ ...cur, [todo.id]: true }));
    try {
      const updated = await backend.todoUpdate({
        id: todo.id,
        title: todo.title,
        contentHtml: todo.contentHtml,
        contentText: todo.contentText,
        priority: todo.priority,
        status: 2,
        dueDate: todo.dueDate,
        completedAt: todo.completedAt ?? null,
      });
      setAttachedTodos((cur) => cur.map((item) => (item.id === updated.id ? updated : item)));
      updateLinkedTodos((cur) =>
        cur.some((item) => item.id === updated.id)
          ? cur.map((item) => (item.id === updated.id ? updated : item))
          : cur,
      );
      useStore.getState().noteSession(session.id, `已标记待办完成：${updated.title}`);
      window.dispatchEvent(new CustomEvent("todo-updated", { detail: { todo: updated } }));
    } catch (e) {
      setError(`更新待办状态失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setCompletingTodoIds((cur) => {
        const next = { ...cur };
        delete next[todo.id];
        return next;
      });
    }
  };

  const applyChoice = async (name: string, choice: Choice) => {
    if (name === "model") await setModel(session.id, choice.id);
    if (name === "effort") await setEffort(session.id, choice.id);
    if (name === "mode") await setMode(session.id, choice.id);
    if (name === "permission") await setPermission(session.id, choice.id);
    clear();
  };

  const runCommand = async (name: string, argument: string) => {
    const store = useStore.getState();
    if (needsChoice(name)) {
      const choice = matchChoice(choicesFor(session, name), argument);
      if (!choice) {
        setText(`/${name} `);
        return;
      }
      await applyChoice(name, choice);
      return;
    }
    if (name === "help") {
      store.noteSession(session.id, helpText(commands));
      clear();
      return;
    }
    if (name === "status") {
      store.noteSession(session.id, statusText(session));
      clear();
      return;
    }
    if (name === "new") {
      store.newSession(paneId);
      clear();
      return;
    }
    if (name === "stop") {
      if (busy) await store.stop(session.id);
      else store.noteSession(session.id, "当前没有进行中的回复");
      clear();
      return;
    }
    if (name === "copy") {
      const last = [...session.items].reverse().find((item) => item.kind === "assistant" && item.text.trim());
      if (!last || last.kind !== "assistant") {
        store.noteSession(session.id, "还没有可复制的回复", true);
      } else {
        try {
          await navigator.clipboard.writeText(last.text);
          store.noteSession(session.id, "已复制上一条回复");
        } catch {
          store.setError("复制失败");
        }
      }
      clear();
      return;
    }
    if (name === "rename") {
      if (!argument) {
        setText("/rename ");
        return;
      }
      await store.renameSession(session.id, argument);
      clear();
      return;
    }
    if (name === "plan" || name === "ask") {
      const mode = session.config.modes.find((item) => item.id === name);
      if (mode) await store.setMode(session.id, mode.id);
      if (name === "plan" && argument) {
        clear();
        onSend(argument, []);
        return;
      }
      clear();
      return;
    }
    if (session.agent === "codex" && (name === "compact" || name === "review")) {
      clear();
      await store.runAgentAction(session.id, name, argument);
      return;
    }
    const known = agentCommand(session, name);
    if (known?.hint && !argument && name !== "review") {
      setText(`/${name} `);
      return;
    }
    clear();
    onSend(argument ? `/${name} ${argument}` : `/${name}`, []);
  };

  const acceptMenu = () => {
    if (choiceMode) {
      const choice = choiceMatches[Math.min(active, choiceMatches.length - 1)];
      if (choice && slash) void applyChoice(slash.name, choice);
      return;
    }
    const command = commandMatches[Math.min(active, commandMatches.length - 1)];
    if (!command) return;
    if (needsChoice(command.name) || command.name === "rename" || (command.hint && command.name !== "review")) {
      setText(`/${command.name} `);
      return;
    }
    void runCommand(command.name, "");
  };

  const insertPrompt = (prompt: string) => {
    const next = text ? `${text}\n\n${prompt}` : prompt;
    setText(next);
    focusCaret(next.length);
  };

  useFileDrop(wrapRef, (paths) => {
    const refs: string[] = [];
    for (const path of new Set(paths)) {
      if (!/\.(png|jpe?g|gif|webp)$/i.test(path)) {
        refs.push(path);
        continue;
      }
      const target = wrapRef.current;
      void backend.readImageDataUrl(path).then((url) => {
        if (target !== wrapRef.current) return;
        if (url.length > Math.ceil(MAX_IMAGE / 3) * 4 + url.indexOf(",") + 1) {
          setError("仅支持 10MB 以内的图片");
          return;
        }
        setImages((cur) => [...cur, url]);
      }).catch((error) => setError(String(error)));
    }
    if (refs.length) insertPrompt(fileReferences(cwd, refs) + " ");
  }, ".chat");

  const focusCaret = (pos: number) => {
    requestAnimationFrame(() => {
      const el = wrapRef.current?.querySelector("textarea");
      if (!el) return;
      el.focus();
      el.setSelectionRange(pos, pos);
      setCaret(pos);
    });
  };

  const acceptMention = (path = mentionFiles[Math.min(active, mentionFiles.length - 1)]) => {
    if (!mention || !path) return;
    const next = applyMention(text, mention, path);
    setText(next.text);
    setCaret(next.caret);
    setMentionFiles([]);
    focusCaret(next.caret);
  };

  const acceptTodoMention = (todo = mentionTodos[Math.min(active, mentionTodos.length - 1)]) => {
    if (!todoMention || !todo) return;
    setAttachedTodos((cur) => (cur.some((item) => item.id === todo.id) ? cur : [...cur, todo]));
    const next = removeTodoMention(text, todoMention);
    setText(next.text);
    setCaret(next.caret);
    setMentionTodos([]);
    focusCaret(next.caret);
  };

  const submit = () => {
    if (switchingTree || session.recalling) return;
    if (menuOpen) {
      acceptMenu();
      return;
    }
    if (mentionOpen) {
      acceptMention();
      return;
    }
    if (todoMentionOpen) {
      acceptTodoMention();
      return;
    }
    if (slash?.name && !images.length && !attachedTodos.length) {
      const local = commands.some((item) => item.name === slash.name && item.source === "app");
      const codexAction = session.agent === "codex" && (slash.name === "compact" || slash.name === "review");
      if (local || codexAction || agentCommand(session, slash.name)) {
        void runCommand(slash.name, slash.argument);
        return;
      }
    }
    if (canSubmit) {
      if (attachedTodos.length > 0) {
        updateLinkedTodos((cur) => {
          const map = new Map(cur.map((item) => [item.id, item]));
          for (const item of attachedTodos) map.set(item.id, item);
          return Array.from(map.values());
        });
      }
      const payload = buildTodoPayload(text, attachedTodos, images);
      onSend(payload.text, payload.images);
      clear();
      return;
    }
    if (canSendQueued) sendQueued(session.id);
  };

  const placeholder =
    session.status === "running"
      ? "回复结束后发送"
      : session.status === "waiting"
        ? "处理完确认后发送"
        : `给 ${agent.name} 发消息，输入 / 命令，@ 提及文件，# 引用待办`;

  const syncCaret = (el: HTMLTextAreaElement) => {
    setCaret(el.selectionStart ?? el.value.length);
  };

  const visibleLinkedTodos = useMemo(
    () => linkedTodos.filter((todo) => !attachedTodoIds.has(todo.id)),
    [linkedTodos, attachedTodoIds],
  );

  return (
    <div
      ref={wrapRef}
      className="composer-wrap"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles(e.dataTransfer.files);
      }}
    >
      <Surface className="composer">
        {queued.length > 0 && (
          <div className="queued">
            <div className="queued-label">排队中</div>
            {queued.map((item) => (
              <div className="queued-item" key={item.id}>
                <div className="queued-preview">{queuedPreview(item.text, item.images)}</div>
                <IconButton
                  size="xs"
                  round
                  label="撤回到输入框"
                  icon={<Undo2 size={12} />}
                  onClick={() => {
                    removeQueued(session.id, item.id);
                    restore(item);
                  }}
                />
                <IconButton
                  className="queued-remove"
                  size="xs"
                  round
                  label="取消排队"
                  icon={<X size={10} />}
                  onClick={() => removeQueued(session.id, item.id)}
                />
              </div>
            ))}
          </div>
        )}
        {visibleLinkedTodos.length > 0 && (
          <div
            className="composer-todos"
            aria-label="本会话关联待办"
            style={{
              alignItems: "center",
              paddingBottom: attachedTodos.length > 0 ? 4 : 8,
              borderBottom: attachedTodos.length > 0 ? "1px solid var(--hair)" : undefined,
              marginBottom: attachedTodos.length > 0 ? 6 : 0,
            }}
          >
            <span style={{ fontSize: 11, color: "var(--g500)", flex: "none" }}>关联待办</span>
            {visibleLinkedTodos.map((todo) => {
              const done = todo.status === 2;
              const updating = Boolean(completingTodoIds[todo.id]);
              return (
                <div
                  className="composer-todo-chip"
                  key={todo.id}
                  title={`${todo.title} (${todo.id})`}
                  style={{
                    maxWidth: 340,
                    borderLeftColor: done ? "#1e8e3e" : "var(--theme)",
                    background: done ? "#f4fbf6" : "var(--g50)",
                  }}
                >
                  {done ? (
                    <CheckCircle2 size={13} style={{ flex: "none", color: "#1e8e3e" }} />
                  ) : (
                    <ListTodo size={13} className="composer-todo-chip__icon" />
                  )}
                  <span
                    className="composer-todo-chip__title"
                    style={done ? { textDecoration: "line-through", color: "var(--g500)" } : undefined}
                  >
                    {todo.title}
                  </span>
                  {done ? (
                    <span
                      className="composer-todo-chip__status"
                      style={{ background: "#e6f4ea", color: "#137333" }}
                    >
                      已完成
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => void markTodoDone(todo)}
                      title="一键标记此待办为已完成"
                      style={{
                        flex: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        padding: "1px 6px",
                        fontSize: 11,
                        borderRadius: 0,
                        border: "1px solid var(--theme-line)",
                        background: "var(--theme-soft)",
                        color: "var(--theme-text)",
                        cursor: updating ? "wait" : "pointer",
                      }}
                    >
                      <Check size={11} />
                      <span>{updating ? "更新中…" : "标记完成"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="composer-todo-chip__remove"
                    aria-label={`关闭关联待办：${todo.title}`}
                    onClick={() => updateLinkedTodos((cur) => cur.filter((item) => item.id !== todo.id))}
                  >
                    <X size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {attachedTodos.length > 0 && (
          <div className="composer-todos" aria-label="已引用的待办">
            {attachedTodos.map((todo) => {
              const imgCount = extractImages(todo.contentHtml).length;
              const done = todo.status === 2;
              const updating = Boolean(completingTodoIds[todo.id]);
              return (
                <div
                  className="composer-todo-chip"
                  key={todo.id}
                  title={`${todo.title} (${todo.id})`}
                  style={{
                    maxWidth: 340,
                    borderLeftColor: done ? "#1e8e3e" : "var(--theme)",
                  }}
                >
                  {done ? (
                    <CheckCircle2 size={13} style={{ flex: "none", color: "#1e8e3e" }} />
                  ) : (
                    <ListTodo size={13} className="composer-todo-chip__icon" />
                  )}
                  <span
                    className="composer-todo-chip__status"
                    style={done ? { background: "#e6f4ea", color: "#137333" } : undefined}
                  >
                    {STATUS_LABEL[todo.status]}
                  </span>
                  <span
                    className="composer-todo-chip__title"
                    style={done ? { textDecoration: "line-through", color: "var(--g500)" } : undefined}
                  >
                    {todo.title}
                  </span>
                  {imgCount > 0 && <span className="composer-todo-chip__meta">含 {imgCount} 图</span>}
                  {!done && (
                    <button
                      type="button"
                      disabled={updating}
                      onClick={() => void markTodoDone(todo)}
                      title="一键标记此待办为已完成"
                      style={{
                        flex: "none",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                        padding: "1px 6px",
                        fontSize: 11,
                        borderRadius: 0,
                        border: "1px solid var(--theme-line)",
                        background: "var(--theme-soft)",
                        color: "var(--theme-text)",
                        cursor: updating ? "wait" : "pointer",
                      }}
                    >
                      <Check size={11} />
                      <span>{updating ? "更新中…" : "标记完成"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="composer-todo-chip__remove"
                    aria-label={`移除待办：${todo.title}`}
                    onClick={() => setAttachedTodos((cur) => cur.filter((item) => item.id !== todo.id))}
                  >
                    <X size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        {images.length > 0 && (
          <div className="attachments">
            {images.map((src, i) => (
              <div className="attachment" key={i}>
                <PreviewImage src={src} alt="待发送图片" />
                <IconButton
                  className="attachment-remove"
                  variant="primary"
                  size="xs"
                  round
                  label="移除图片"
                  icon={<X size={10} />}
                  onClick={() => setImages((c) => c.filter((_, j) => j !== i))}
                />
              </div>
            ))}
          </div>
        )}
        {todoMentionOpen && todoMention && (
          <div className="mention-menu" id="todo-mention-menu" ref={menuRef} role="listbox" aria-label="待办事项">
            {mentionTodos.map((todo, index) => {
              const meta = [STATUS_LABEL[todo.status], PRIORITY_LABEL[todo.priority], todo.dueDate].filter(Boolean).join(" · ");
              return (
                <button
                  type="button"
                  key={todo.id}
                  role="option"
                  aria-selected={index === active}
                  className={index === active ? "slash-item is-active" : "slash-item"}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => acceptTodoMention(todo)}
                >
                  <strong>{attachedTodoIds.has(todo.id) ? `✓ ${todo.title}` : todo.title}</strong>
                  <span>{meta}</span>
                </button>
              );
            })}
          </div>
        )}
        {mentionOpen && mention && (
          <div className="mention-menu" id="mention-menu" ref={menuRef} role="listbox" aria-label="文件">
            {mentionFiles.map((path, index) => {
              const parts = mentionParts(path);
              return (
                <button
                  type="button"
                  key={path}
                  role="option"
                  aria-selected={index === active}
                  className={index === active ? "slash-item is-active" : "slash-item"}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => acceptMention(path)}
                >
                  <strong>{parts.name}</strong>
                  {parts.dir && <span>{parts.dir}</span>}
                </button>
              );
            })}
          </div>
        )}
        {menuOpen && (
          <div className="slash-menu" id="slash-menu" ref={menuRef} role="listbox" aria-label={choiceMode ? "可选值" : "命令"}>
            {choiceMode
              ? choiceMatches.map((choice, index) => (
                  <button
                    type="button"
                    key={choice.id}
                    role="option"
                    aria-selected={index === active}
                    className={index === active ? "slash-item is-active" : "slash-item"}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => slash && void applyChoice(slash.name, choice)}
                  >
                    <strong>{choice.name}</strong>
                    {choice.description && <span>{choice.description}</span>}
                  </button>
                ))
              : commandMatches.map((command: SlashEntry, index) => (
                  <button
                    type="button"
                    key={command.name}
                    role="option"
                    aria-selected={index === active}
                    className={index === active ? "slash-item is-active" : "slash-item"}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => {
                      setActive(index);
                      if (needsChoice(command.name) || command.name === "rename" || (command.hint && command.name !== "review")) {
                        setText(`/${command.name} `);
                      }
                      else void runCommand(command.name, "");
                    }}
                  >
                    <strong>/{command.name}</strong>
                    <span>{command.description}</span>
                  </button>
                ))}
          </div>
        )}
        <Textarea
          value={text}
          aria-label="消息输入框"
          aria-expanded={menuOpen || mentionOpen || todoMentionOpen}
          aria-controls={menuOpen ? "slash-menu" : mentionOpen ? "mention-menu" : todoMentionOpen ? "todo-mention-menu" : undefined}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value);
            syncCaret(e.target);
          }}
          onSelect={(e) => syncCaret(e.currentTarget)}
          onClick={(e) => syncCaret(e.currentTarget)}
          onKeyUp={(e) => syncCaret(e.currentTarget)}
          onPaste={(e) => {
            if (addFiles(e.clipboardData.files)) e.preventDefault();
          }}
          onKeyDown={(e) => {
            // macOS WebKit 可能在确认候选词的 keydown 前结束组合输入，此时键码仍为 229。
            if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
            const openSize = menuOpen ? menuSize : mentionOpen ? mentionSize : todoMentionOpen ? todoMentionSize : 0;
            if (openSize > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              const delta = e.key === "ArrowDown" ? 1 : -1;
              setActive((cur) => (cur + delta + openSize) % openSize);
              return;
            }
            if (menuOpen && e.key === "Escape") {
              e.preventDefault();
              setDismissed(true);
              return;
            }
            if (mentionOpen && e.key === "Escape") {
              e.preventDefault();
              setMentionDismissed(true);
              return;
            }
            if (todoMentionOpen && e.key === "Escape") {
              e.preventDefault();
              setTodoDismissed(true);
              return;
            }
            if (menuOpen && e.key === "Tab") {
              e.preventDefault();
              acceptMenu();
              return;
            }
            if (mentionOpen && e.key === "Tab") {
              e.preventDefault();
              acceptMention();
              return;
            }
            if (todoMentionOpen && e.key === "Tab") {
              e.preventDefault();
              acceptTodoMention();
              return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          <IconButton label="添加图片" icon={<ImagePlus size={15} />} onClick={() => fileRef.current?.click()} />
          <input
            ref={fileRef}
            type="file"
            accept={IMAGE_TYPES.join(",")}
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {session.loaded && config.models.length > 0 && (
            <Select
              className="composer-select"
              label="模型"
              placement="top"
              icon={<Cpu size={13} />}
              value={config.model ?? config.models[0].id}
              options={config.models.map((m) => ({ value: m.id, label: m.name }))}
              onChange={(model) => void setModel(session.id, model)}
            />
          )}
          {session.loaded && config.efforts.length > 1 && (
            <Select
              className="composer-select"
              label="思考强度"
              placement="top"
              icon={<Brain size={13} />}
              value={config.effort ?? config.efforts[0].id}
              options={config.efforts.map((e) => ({ value: e.id, label: e.name }))}
              onChange={(effort) => void setEffort(session.id, effort)}
            />
          )}
          {session.loaded && config.modes.length > 0 && (
            <Select
              className="composer-select"
              label="模式"
              placement="top"
              icon={<SlidersHorizontal size={13} />}
              value={config.mode ?? config.modes[0].id}
              options={config.modes.map((m) => ({ value: m.id, label: m.name }))}
              onChange={(mode) => void setMode(session.id, mode)}
            />
          )}
          {session.loaded && config.permissions.length > 0 && (
            <Select
              className="composer-select"
              label="权限"
              placement="top"
              width={280}
              icon={<ShieldCheck size={13} />}
              value={config.permission ?? config.permissions[0].id}
              options={config.permissions.map((p) => ({ value: p.id, label: p.name, description: p.description }))}
              onChange={(permission) => void setPermission(session.id, permission)}
            />
          )}
          <PromptPicker session={session} onInsert={insertPrompt} />
          <TodoPicker session={session} attachedIds={attachedTodoIds} onToggle={toggleTodo} />
          <IconButton
            label="每日工作总结"
            icon={<CalendarCheck size={15} />}
            onClick={() => insertPrompt(DAILY_SUMMARY_PROMPT)}
          />
          <div className="spacer" />
          {session.loaded && !session.remoteId && session.status === "idle" && (
            <DraftWorktree paneId={paneId} session={session} busy={switchingTree} setBusy={setSwitchingTree} />
          )}
          {busy ? (
            <>
              {session.activePrompt && (
                <IconButton
                  round
                  label={session.recalling ? "正在撤回…" : session.agent === "codex"
                    ? "撤回本轮并重新编辑（不还原文件）" : "停止并重新编辑（保留历史记录）"}
                  icon={<Undo2 size={16} />}
                  disabled={session.recalling}
                  onClick={() => {
                    const item = session.items.find((it) => it.id === session.activePrompt);
                    if (item?.kind !== "user") return;
                    if (recall(session.id, item.id)) restore(item);
                  }}
                />
              )}
              {canSubmit && !session.recalling && (
                <IconButton
                  className="send-btn"
                  variant="primary"
                  round
                  label="排队发送"
                  icon={<ArrowUp size={16} />}
                  onClick={submit}
                />
              )}
              <IconButton
                className="send-btn"
                variant="primary"
                round
                disabled={session.recalling}
                label="停止"
                icon={<Square size={11} fill="currentColor" />}
                onClick={() => stop(session.id)}
              />
            </>
          ) : (
            <IconButton
              className="send-btn"
              variant="primary"
              round
              label={canSendQueued ? "发送排队" : "发送"}
              icon={<ArrowUp size={16} />}
              disabled={switchingTree || (!canSend && !menuOpen && !mentionOpen && !todoMentionOpen)}
              onClick={submit}
            />
          )}
        </div>
      </Surface>
    </div>
  );
}
