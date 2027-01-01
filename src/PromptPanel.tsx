import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, CheckSquare, MessageSquareText, Pencil, Plus, Sparkles, Trash2, Undo2, X } from "lucide-react";
import { AGENTS } from "./agents";
import { resolveDefaultAi } from "./aiSettings";
import { backend } from "./backend";
import { RailIcon } from "./components/RailIcon";
import { useStore } from "./store";
import { Button, ConfirmDialog, Dialog, EmptyState, IconButton, Indicator, Textarea, cx } from "./ui";

const GAP = 12;

function buildPromptGeneratorInput(idea: string) {
  return [
    "你是一名资深提示词工程师。请根据下面用户的简短想法，编写一段清晰、专业、结构合理、可直接复制发给 AI 编程助手的常用提示词。",
    "要求：",
    "1. 保持与用户输入相同的语言（中文输入则输出中文）。",
    "2. 直接输出最终提示词正文，不要包含开场白、解释说明、Markdown 代码块包裹或多余引号。",
    "3. 不要调用任何工具，也不要读取任何本地文件。",
    "",
    "用户想法：",
    idea.trim(),
  ].join("\n");
}

export function PromptRailButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <IconButton label="常用提示词" active={open} icon={<RailIcon name="prompts" />} onClick={onToggle} />;
}

export function PromptWorkspace({
  onClose,
  leaving = false,
  onSlideEnd,
}: {
  onClose: () => void;
  leaving?: boolean;
  onSlideEnd?: () => void;
}) {
  const prompts = useStore((s) => s.prompts);
  const available = useStore((s) => s.available);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [prevDraft, setPrevDraft] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef<Map<string, DOMRect> | null>(null);
  const genSeqRef = useRef(0);
  const editingPrompt = prompts.find((prompt) => prompt.id === editing) ?? null;
  const defaultAi = resolveDefaultAi(available);
  const selectedSet = new Set(selected);
  const allSelected = prompts.length > 0 && prompts.every((p) => selectedSet.has(p.id));

  const exitSelect = () => {
    setSelecting(false);
    setSelected([]);
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    setSelected(allSelected ? [] : prompts.map((p) => p.id));
  };

  useLayoutEffect(() => {
    const prevRects = prevRectsRef.current;
    const grid = gridRef.current;
    if (!prevRects || !grid) return;
    prevRectsRef.current = null;

    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".prompt-card"));
    const moved: HTMLElement[] = [];
    for (const el of cards) {
      const id = el.dataset.prompt;
      const prev = id ? prevRects.get(id) : undefined;
      if (!prev) continue;
      const next = el.getBoundingClientRect();
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      el.style.transition = "none";
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      moved.push(el);
    }
    if (moved.length === 0) return;

    void grid.offsetWidth;
    requestAnimationFrame(() => {
      for (const el of moved) {
        el.style.transition = "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)";
        el.style.transform = "";
        const clear = () => {
          el.style.transition = "";
          el.removeEventListener("transitionend", clear);
        };
        el.addEventListener("transitionend", clear);
      }
    });
  }, [prompts]);

  const startDrag = (id: string, e: ReactPointerEvent) => {
    if (selecting || e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;

    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        active = true;
        setDragging(id);
      }
      const grid = gridRef.current;
      if (!grid) return;
      const cards = Array.from(grid.querySelectorAll<HTMLElement>(".prompt-card"));
      const target = cards.findIndex((el) => {
        const r = el.getBoundingClientRect();
        return (
          ev.clientX >= r.left - GAP / 2 &&
          ev.clientX <= r.right + GAP / 2 &&
          ev.clientY >= r.top - GAP / 2 &&
          ev.clientY <= r.bottom + GAP / 2
        );
      });
      if (target < 0) return;
      const list = useStore.getState().prompts;
      const to = list.findIndex((p) => p.id === cards[target].dataset.prompt);
      if (to < 0 || to === list.findIndex((p) => p.id === id)) return;
      const rects = new Map<string, DOMRect>();
      for (const el of cards) {
        if (el.dataset.prompt) rects.set(el.dataset.prompt, el.getBoundingClientRect());
      }
      prevRectsRef.current = rects;
      useStore.getState().movePrompt(id, to);
    };

    const up = () => {
      setDragging(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const closeEditor = () => {
    genSeqRef.current += 1;
    setEditing(null);
    setDraft("");
    setPrevDraft(null);
    setGenerating(false);
    setAiError(null);
  };

  const startCreate = () => {
    genSeqRef.current += 1;
    setEditing("new");
    setDraft("");
    setPrevDraft(null);
    setGenerating(false);
    setAiError(null);
  };

  const startEdit = (id: string, text: string) => {
    genSeqRef.current += 1;
    setEditing(id);
    setDraft(text);
    setPrevDraft(null);
    setGenerating(false);
    setAiError(null);
  };

  const generateWithAi = async () => {
    const idea = draft.trim();
    if (!idea || !defaultAi || generating) return;
    const seq = ++genSeqRef.current;
    setGenerating(true);
    setAiError(null);
    try {
      const result = await backend.aiComplete(defaultAi, buildPromptGeneratorInput(idea));
      if (seq !== genSeqRef.current) return;
      setPrevDraft(draft);
      setDraft(result.trim());
    } catch (error) {
      if (seq !== genSeqRef.current) return;
      setAiError(`生成失败：${String(error)}`);
    } finally {
      if (seq === genSeqRef.current) setGenerating(false);
    }
  };

  const undoGenerate = () => {
    if (prevDraft === null) return;
    setDraft(prevDraft);
    setPrevDraft(null);
    setAiError(null);
  };

  const save = () => {
    if (generating) return;
    const text = draft.trim();
    if (!text) return;
    if (editing === "new") useStore.getState().addPrompt(text);
    else if (editing) useStore.getState().updatePrompt(editing, text);
    closeEditor();
  };

  return (
    <section
      className={cx("prompt-workspace", leaving && "is-leaving")}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onSlideEnd?.();
      }}
    >
      <header className="prompt-ws-header">
        <div className="prompt-ws-left">
          <MessageSquareText size={18} className="prompt-ws-icon" />
          <h1 className="prompt-ws-title">常用提示词</h1>
          <span className="prompt-ws-sub">{prompts.length} 条 · 拖拽卡片可调整顺序</span>
        </div>
        <div className="prompt-ws-actions">
          {selecting ? (
            <>
              <Button size="sm" onClick={toggleSelectAll}>
                {allSelected ? "取消全选" : "全选"}
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={<Trash2 size={14} />}
                disabled={selected.length === 0}
                onClick={() => setRemoving(selected)}
              >
                删除{selected.length > 0 ? ` (${selected.length})` : ""}
              </Button>
              <Button size="sm" onClick={exitSelect}>
                取消
              </Button>
            </>
          ) : (
            <>
              {prompts.length > 0 && (
                <Button size="sm" icon={<CheckSquare size={14} />} onClick={() => setSelecting(true)}>
                  多选
                </Button>
              )}
              <Button variant="primary" icon={<Plus size={14} />} onClick={startCreate}>
                新建提示词
              </Button>
            </>
          )}
          <IconButton label="关闭常用提示词" icon={<X size={16} />} onClick={onClose} />
        </div>
      </header>

      <div className="prompt-ws-body">
        {prompts.length === 0 ? (
          <div className="prompt-ws-empty">
            <EmptyState
              icon={<MessageSquareText size={32} />}
              title="还没有常用提示词"
              description="新建一段话后，可以在聊天输入栏里直接一键发送。"
            >
              <Button variant="primary" icon={<Plus size={14} />} onClick={startCreate}>
                新建提示词
              </Button>
            </EmptyState>
          </div>
        ) : (
          <div ref={gridRef} className={cx("prompt-grid prompt-ws-grid", dragging && "is-dragging")}>
            {prompts.map((prompt) => {
              const isSelected = selectedSet.has(prompt.id);
              return (
                <article
                  className={cx(
                    "prompt-card",
                    dragging === prompt.id && "is-dragging",
                    selecting && "is-selecting",
                    selecting && isSelected && "is-selected",
                  )}
                  key={prompt.id}
                  data-prompt={prompt.id}
                  onPointerDown={(e) => startDrag(prompt.id, e)}
                  onClick={selecting ? () => toggleSelect(prompt.id) : undefined}
                >
                  <p>{prompt.text}</p>
                  <div className="prompt-card__actions">
                    {selecting ? (
                      <span className={cx("prompt-card__check", isSelected && "is-checked")} aria-hidden="true">
                        {isSelected && <Check size={18} strokeWidth={2.6} />}
                      </span>
                    ) : (
                      <>
                        <IconButton
                          label="编辑提示词"
                          size="sm"
                          icon={<Pencil size={14} />}
                          onClick={() => startEdit(prompt.id, prompt.text)}
                        />
                        <IconButton
                          label="删除提示词"
                          size="sm"
                          icon={<Trash2 size={14} />}
                          onClick={() => setRemoving([prompt.id])}
                        />
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <Dialog
        open={!!editing}
        title={editing === "new" ? "新建提示词" : "编辑提示词"}
        width={560}
        onClose={closeEditor}
        footer={
          <>
            <Button onClick={closeEditor}>取消</Button>
            <Button variant="primary" disabled={!draft.trim() || generating} onClick={save}>
              保存
            </Button>
          </>
        }
      >
        <div className="prompt-ai-bar">
          <span className="prompt-ai-meta">
            {defaultAi ? `默认 AI：${AGENTS[defaultAi].name}` : "未检测到可用 AI（请前往设置 → AI）"}
          </span>
          <div className="prompt-ai-actions">
            {prevDraft !== null && !generating && (
              <Button size="sm" variant="ghost" icon={<Undo2 size={13} />} onClick={undoGenerate}>
                撤销生成
              </Button>
            )}
            <Button
              size="sm"
              icon={generating ? <Indicator variant="loading" /> : <Sparkles size={13} />}
              disabled={!defaultAi || !draft.trim() || generating}
              title={!defaultAi ? "请先在设置 → AI 中确认可用的 AI" : !draft.trim() ? "请先输入大概意思" : "根据当前内容由 AI 一键扩写为完整提示词"}
              onClick={() => void generateWithAi()}
            >
              {generating ? "生成中…" : "AI 一键生成"}
            </Button>
          </div>
        </div>
        <Textarea
          rows={7}
          maxHeight={320}
          value={draft}
          disabled={generating}
          placeholder="输入提示词内容，或先写大概意思再点右上角「AI 一键生成」"
          onChange={(event) => {
            setDraft(event.target.value);
            if (aiError) setAiError(null);
          }}
        />
        {aiError && <p className="prompt-ai-error">{aiError}</p>}
        {editingPrompt && <p className="prompt-edit-hint">保存后，输入栏里可以直接发送这段话。</p>}
      </Dialog>

      <ConfirmDialog
        open={!!removing}
        title={removing && removing.length > 1 ? `删除 ${removing.length} 条提示词` : "删除提示词"}
        confirmLabel="删除"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing && removing.length > 0) {
            useStore.getState().removePrompts(removing);
            if (selecting) exitSelect();
          }
          setRemoving(null);
        }}
      >
        {removing && removing.length > 1
          ? `确定要删除选中的 ${removing.length} 条常用提示词吗？删除后不能恢复。`
          : "删除后不能恢复。"}
      </ConfirmDialog>
    </section>
  );
}
