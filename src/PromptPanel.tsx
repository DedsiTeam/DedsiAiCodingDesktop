import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, CheckSquare, MessageSquareText, Pencil, Plus, Trash2, X } from "lucide-react";
import { RailIcon } from "./components/RailIcon";
import { useStore } from "./store";
import { Button, ConfirmDialog, Dialog, EmptyState, IconButton, Textarea, cx } from "./ui";

const GAP = 12;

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
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [removing, setRemoving] = useState<string[] | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dragging, setDragging] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef<Map<string, DOMRect> | null>(null);
  const editingPrompt = prompts.find((prompt) => prompt.id === editing) ?? null;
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

  const startCreate = () => {
    setEditing("new");
    setDraft("");
  };

  const startEdit = (id: string, text: string) => {
    setEditing(id);
    setDraft(text);
  };

  const save = () => {
    const text = draft.trim();
    if (!text) return;
    if (editing === "new") useStore.getState().addPrompt(text);
    else if (editing) useStore.getState().updatePrompt(editing, text);
    setEditing(null);
    setDraft("");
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
        width={520}
        onClose={() => setEditing(null)}
        footer={
          <>
            <Button onClick={() => setEditing(null)}>取消</Button>
            <Button variant="primary" disabled={!draft.trim()} onClick={save}>
              保存
            </Button>
          </>
        }
      >
        <Textarea
          rows={6}
          maxHeight={280}
          value={draft}
          placeholder="输入一段常用提示词"
          onChange={(event) => setDraft(event.target.value)}
        />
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
