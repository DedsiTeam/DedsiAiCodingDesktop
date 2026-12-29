import { useEffect, useRef, useState } from "react";
import { ArrowUp, Brain, Cpu, ImagePlus, ShieldCheck, SlidersHorizontal, Square, X } from "lucide-react";
import { AGENTS } from "../agents";
import { composerDrafts as drafts, useStore } from "../store";
import type { Session } from "../types";
import { IconButton, PreviewImage, Select, Surface, Textarea } from "../ui";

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

export function Composer({ session, onSend }: { session: Session; onSend: (text: string, images: string[]) => void }) {
  const { stop, sendQueued, removeQueued, setModel, setMode, setEffort, setPermission, setError } = useStore.getState();
  const agent = AGENTS[session.agent];
  const { config } = session;
  const [text, setText] = useState(() => drafts.get(session.id)?.text ?? "");
  const [images, setImages] = useState<string[]>(() => drafts.get(session.id)?.images ?? []);
  useEffect(() => {
    if (text || images.length) drafts.set(session.id, { text, images });
    else drafts.delete(session.id);
  }, [session.id, text, images]);
  const fileRef = useRef<HTMLInputElement>(null);

  const busy = session.status === "running" || session.status === "waiting";
  const hasDraft = text.trim().length > 0 || images.length > 0;
  const canSubmit = session.loaded && hasDraft;
  const queued = session.queued ?? [];
  const canSendQueued = session.loaded && !busy && !hasDraft && queued.length > 0;
  const canSend = (canSubmit && !busy) || canSendQueued;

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

  const submit = () => {
    if (canSubmit) {
      onSend(text.trim(), images);
      setText("");
      setImages([]);
      return;
    }
    if (canSendQueued) sendQueued(session.id);
  };

  const placeholder =
    session.status === "running"
      ? "回复结束后发送"
      : session.status === "waiting"
        ? "处理完确认后发送"
        : `给 ${agent.name} 发消息`;

  return (
    <div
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
        <Textarea
          value={text}
          aria-label="消息输入框"
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            if (addFiles(e.clipboardData.files)) e.preventDefault();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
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
          <div className="spacer" />
          {busy ? (
            <>
              {canSubmit && (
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
              disabled={!canSend}
              onClick={submit}
            />
          )}
        </div>
      </Surface>
    </div>
  );
}
