import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Brain, Cpu, ImagePlus, ShieldCheck, SlidersHorizontal, Square, Undo2, X } from "lucide-react";
import { AGENTS, sessionCwd } from "../agents";
import { backend } from "../backend";
import { composerDrafts as drafts, useStore } from "../store";
import type { Choice, Session } from "../types";
import { IconButton, PreviewImage, Select, Surface, Textarea } from "../ui";
import { DraftWorktree } from "./DraftWorktree";
import { PromptPicker } from "./PromptPicker";
import { applyMention, mentionParts, parseMention } from "./mention";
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

export function Composer({ session, paneId, onSend }: { paneId: string; session: Session; onSend: (text: string, images: string[]) => void }) {
  const { stop, recall, sendQueued, removeQueued, setModel, setMode, setEffort, setPermission, setError } = useStore.getState();
  const agent = AGENTS[session.agent];
  const { config } = session;
  const [switchingTree, setSwitchingTree] = useState(false);
  const [text, setText] = useState(() => drafts.get(session.id)?.text ?? "");
  const [images, setImages] = useState<string[]>(() => drafts.get(session.id)?.images ?? []);
  const [caret, setCaret] = useState(() => (drafts.get(session.id)?.text ?? "").length);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [mentionFiles, setMentionFiles] = useState<string[]>([]);
  useEffect(() => {
    if (text || images.length) drafts.set(session.id, { text, images });
    else drafts.delete(session.id);
  }, [session.id, text, images]);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const mentionSeq = useRef(0);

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

  const restore = (item: { text: string; images: string[] }) => {
    setText((current) => [item.text, current].filter(Boolean).join("\n\n"));
    setImages((current) => [...item.images, ...current]);
    requestAnimationFrame(() => {
      const field = wrapRef.current?.querySelector("textarea");
      field?.focus();
      field?.setSelectionRange(item.text.length, item.text.length);
      setCaret(item.text.length);
    });
  };

  const busy = session.status === "running" || session.status === "waiting";
  const hasDraft = text.trim().length > 0 || images.length > 0;
  const canSubmit = session.loaded && hasDraft;
  const queued = session.queued ?? [];
  const canSendQueued = session.loaded && !busy && !hasDraft && queued.length > 0;
  const canSend = (canSubmit && !busy) || canSendQueued;

  const slash = images.length ? null : parseSlash(text);
  const commands = useMemo(() => commandList(session), [session]);
  const choiceMode = !!slash && slash.choosing && needsChoice(slash.name);
  const commandMatches = slash && !slash.choosing ? filterCommands(commands, slash.name) : [];
  const choiceMatches = choiceMode ? filterChoices(choicesFor(session, slash.name), slash.argument) : [];
  const menuOpen = !!slash && !dismissed && (choiceMode ? choiceMatches.length > 0 : commandMatches.length > 0);
  const menuSize = choiceMode ? choiceMatches.length : commandMatches.length;
  const mention = menuOpen ? null : parseMention(text, caret);
  const mentionOpen = !!mention && !mentionDismissed && mentionFiles.length > 0;
  const mentionSize = mentionFiles.length;
  const cwd = sessionCwd(session);

  useEffect(() => {
    setActive(0);
    setDismissed(false);
    setMentionDismissed(false);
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
    const item = menuRef.current?.querySelector<HTMLElement>("[aria-selected='true']");
    item?.scrollIntoView({ block: "nearest" });
  }, [active, menuOpen, mentionOpen]);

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
    if (slash?.name && !images.length) {
      const local = commands.some((item) => item.name === slash.name && item.source === "app");
      const codexAction = session.agent === "codex" && (slash.name === "compact" || slash.name === "review");
      if (local || codexAction || agentCommand(session, slash.name)) {
        void runCommand(slash.name, slash.argument);
        return;
      }
    }
    if (canSubmit) {
      onSend(text.trim(), images);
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
        : `给 ${agent.name} 发消息，输入 / 查看命令，输入 @ 提及文件`;

  const syncCaret = (el: HTMLTextAreaElement) => {
    setCaret(el.selectionStart ?? el.value.length);
  };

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
      <Surface
        className="composer"
        onPointerMove={({ currentTarget, clientX, clientY, pointerType }) => {
          if (pointerType !== "mouse") return;
          const rect = currentTarget.getBoundingClientRect();
          currentTarget.style.setProperty("--glint", `${clientX - rect.left}px ${clientY - rect.top}px`);
        }}
        onPointerLeave={({ currentTarget }) => currentTarget.style.removeProperty("--glint")}
      >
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
          aria-expanded={menuOpen || mentionOpen}
          aria-controls={menuOpen ? "slash-menu" : mentionOpen ? "mention-menu" : undefined}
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
            const openSize = menuOpen ? menuSize : mentionOpen ? mentionSize : 0;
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
          <PromptPicker session={session} onSend={onSend} />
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
                    recall(session.id, item.id);
                    restore(item);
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
              disabled={switchingTree || (!canSend && !menuOpen && !mentionOpen)}
              onClick={submit}
            />
          )}
        </div>
      </Surface>
    </div>
  );
}
