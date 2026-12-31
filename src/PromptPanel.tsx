import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { RailIcon } from "./components/RailIcon";
import { useStore } from "./store";
import { Button, ConfirmDialog, Dialog, IconButton, Textarea } from "./ui";

export function PromptPanel() {
  const prompts = useStore((s) => s.prompts);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const editingPrompt = prompts.find((prompt) => prompt.id === editing) ?? null;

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
    <>
      <IconButton label="常用提示词" icon={<RailIcon name="prompts" />} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      <Dialog
        open={open}
        title="常用提示词"
        width={760}
        className="prompt-dialog"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button icon={<Plus size={14} />} onClick={startCreate}>新建</Button>
            <Button onClick={() => setOpen(false)}>关闭</Button>
          </>
        }
      >
        {prompts.length === 0 ? (
          <p className="prompt-empty">还没有常用提示词。新建一段话后，可以在输入栏里直接发送。</p>
        ) : (
          <div className="prompt-grid">
            {prompts.map((prompt) => (
              <article className="prompt-card" key={prompt.id}>
                <p>{prompt.text}</p>
                <div className="prompt-card__actions">
                  <IconButton label="编辑提示词" size="sm" icon={<Pencil size={14} />} onClick={() => startEdit(prompt.id, prompt.text)} />
                  <IconButton label="删除提示词" size="sm" icon={<Trash2 size={14} />} onClick={() => setRemoving(prompt.id)} />
                </div>
              </article>
            ))}
          </div>
        )}
      </Dialog>
      <Dialog
        open={!!editing}
        title={editing === "new" ? "新建提示词" : "编辑提示词"}
        width={520}
        onClose={() => setEditing(null)}
        footer={
          <>
            <Button onClick={() => setEditing(null)}>取消</Button>
            <Button variant="primary" disabled={!draft.trim()} onClick={save}>保存</Button>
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
        title="删除提示词"
        confirmLabel="删除"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) useStore.getState().removePrompt(removing);
          setRemoving(null);
        }}
      >
        删除后不能恢复。
      </ConfirmDialog>
    </>
  );
}
