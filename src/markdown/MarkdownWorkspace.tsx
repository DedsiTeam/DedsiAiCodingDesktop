import { useFileDrop } from "../fileDrop";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Bold,
  Check,
  Code,
  Columns2,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  FolderOpen,
  Heading1,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  Lock,
  Quote,
  Save,
  SaveAll,
  Strikethrough,
  Table,
  Unlock,
  Upload,
  X,
} from "lucide-react";
import { backend } from "../backend";
import { useStore } from "../store";
import { ConfirmDialog, IconButton, Markdown, cx } from "../ui";
import { CodeMirrorEditor, type CodeMirrorHandle } from "./CodeMirrorEditor";
import { useMarkdownStore, type MarkdownViewMode } from "./store";
import "./MarkdownWorkspace.css";

interface MarkdownWorkspaceProps {
  onClose: () => void;
  leaving?: boolean;
  onSlideEnd?: () => void;
}

type PendingAction =
  | { kind: "new" }
  | { kind: "open" }
  | { kind: "load"; content: string; fileName: string; filePath: string | null };

const ALLOWED_EXT = /\.(md|markdown|mdown|mkd|mdx|txt)$/i;

function extractFileName(filePath: string): string {
  const parts = filePath.replace(/\\/g, "/").split("/");
  return parts[parts.length - 1] || "未命名.md";
}

function extractDirPath(filePath: string | null): string | null {
  if (!filePath) return null;
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  if (idx <= 0) return null;
  return filePath.slice(0, idx);
}

function ensureMdExtension(name: string): string {
  const trimmed = name.trim() || "未命名.md";
  return /\.[a-z0-9]+$/i.test(trimmed) ? trimmed : `${trimmed}.md`;
}

export function MarkdownWorkspace({ onClose, leaving = false, onSlideEnd }: MarkdownWorkspaceProps) {
  const content = useMarkdownStore((s) => s.content);
  const savedContent = useMarkdownStore((s) => s.savedContent);
  const fileName = useMarkdownStore((s) => s.fileName);
  const filePath = useMarkdownStore((s) => s.filePath);
  const splitRatio = useMarkdownStore((s) => s.splitRatio);
  const viewMode = useMarkdownStore((s) => s.viewMode);
  const syncScroll = useMarkdownStore((s) => s.syncScroll);
  const { setContent, newDocument, loadDocument, markSaved, setSplitRatio, setViewMode, toggleSyncScroll } =
    useMarkdownStore.getState();

  const dirty = content !== savedContent;
  const deferredContent = useDeferredValue(content);
  const basePath = useMemo(() => extractDirPath(filePath), [filePath]);

  const workspaceRef = useRef<HTMLElement>(null);
  const editorRef = useRef<CodeMirrorHandle>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const scrollLockRef = useRef<"editor" | "preview" | null>(null);
  const scrollLockTimerRef = useRef<number | null>(null);

  const [dragOver, setDragOver] = useState(false);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const stats = useMemo(() => {
    const lines = content.length === 0 ? 0 : content.split(/\r?\n/).length;
    const chars = content.length;
    return { lines, chars };
  }, [content]);

  const showNotice = useCallback((message: string) => {
    setSavedNotice(message);
  }, []);

  useEffect(() => {
    if (!savedNotice) return;
    const timer = window.setTimeout(() => setSavedNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [savedNotice]);

  useEffect(() => {
    return () => {
      if (scrollLockTimerRef.current !== null) window.clearTimeout(scrollLockTimerRef.current);
    };
  }, []);

  const performSaveAs = useCallback(async () => {
    const state = useMarkdownStore.getState();
    setSaving(true);
    try {
      const defaultTarget = state.filePath || ensureMdExtension(state.fileName);
      const picked = await backend.saveFile("保存 Markdown 文件", defaultTarget, "Markdown", ["md", "markdown"]);
      if (!picked) return false;
      const finalPath = /\.[a-z0-9]+$/i.test(picked) ? picked : `${picked}.md`;
      await backend.writeTextFile(finalPath, state.content);
      markSaved(finalPath, extractFileName(finalPath), state.content);
      showNotice("已保存");
      return true;
    } catch (error) {
      useStore.getState().setError(`保存 Markdown 失败：${String(error)}`);
      return false;
    } finally {
      setSaving(false);
    }
  }, [markSaved, showNotice]);

  const performSave = useCallback(async () => {
    const state = useMarkdownStore.getState();
    if (!state.filePath) {
      return performSaveAs();
    }
    setSaving(true);
    try {
      await backend.writeTextFile(state.filePath, state.content);
      markSaved(state.filePath, extractFileName(state.filePath), state.content);
      showNotice("已保存");
      return true;
    } catch (error) {
      useStore.getState().setError(`保存 Markdown 失败：${String(error)}`);
      return false;
    } finally {
      setSaving(false);
    }
  }, [markSaved, performSaveAs, showNotice]);

  const performOpenDialog = useCallback(async () => {
    try {
      const picked = await backend.pickMarkdown();
      if (!picked) return;
      const text = await backend.readTextFile(picked);
      loadDocument({
        content: text,
        fileName: extractFileName(picked),
        filePath: picked,
      });
      showNotice("已打开");
    } catch (error) {
      useStore.getState().setError(`打开 Markdown 失败：${String(error)}`);
    }
  }, [loadDocument, showNotice]);

  const requestNew = useCallback(() => {
    const state = useMarkdownStore.getState();
    if (state.content !== state.savedContent) {
      setPendingAction({ kind: "new" });
      return;
    }
    newDocument();
    editorRef.current?.focus();
  }, [newDocument]);

  const requestOpen = useCallback(() => {
    const state = useMarkdownStore.getState();
    if (state.content !== state.savedContent) {
      setPendingAction({ kind: "open" });
      return;
    }
    void performOpenDialog();
  }, [performOpenDialog]);

  const importDocument = useCallback(async (fileName: string, read: () => Promise<string>) => {
    try {
      const content = await read();
      const state = useMarkdownStore.getState();
      const doc = { content, fileName, filePath: null };
      if (state.content !== state.savedContent) {
        setPendingAction({ kind: "load", ...doc });
      } else {
        loadDocument(doc);
        showNotice(`已导入 ${fileName}`);
      }
    } catch (error) {
      useStore.getState().setError(`读取拖入文件失败：${String(error)}`);
    }
  }, [loadDocument, showNotice]);

  useFileDrop(workspaceRef, (paths) => {
    const path = paths.find((path) => ALLOWED_EXT.test(path));
    if (!path) {
      useStore.getState().setError("请拖入 Markdown 或文本文件");
      return;
    }
    void importDocument(extractFileName(path), () => backend.readTextFile(path));
  });

  const handleFiles = (files: FileList) => {
    const target = Array.from(files).find((f) => ALLOWED_EXT.test(f.name)) ?? files[0];
    if (!target) return;
    if (!ALLOWED_EXT.test(target.name) && target.type && !target.type.startsWith("text/")) {
      useStore.getState().setError(`不支持的文件格式：${target.name}（请拖入 .md 或文本文件）`);
      return;
    }
    void importDocument(target.name, () => target.text());
  };

  const confirmPending = useCallback(() => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;
    if (action.kind === "new") {
      newDocument();
      editorRef.current?.focus();
    } else if (action.kind === "open") {
      void performOpenDialog();
    } else {
      loadDocument({
        content: action.content,
        fileName: action.fileName,
        filePath: action.filePath,
      });
      showNotice(`已导入 ${action.fileName}`);
    }
  }, [loadDocument, newDocument, pendingAction, performOpenDialog, showNotice]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (event.shiftKey) void performSaveAs();
        else void performSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [performSave, performSaveAs]);

  const lockScroll = (source: "editor" | "preview") => {
    scrollLockRef.current = source;
    if (scrollLockTimerRef.current !== null) window.clearTimeout(scrollLockTimerRef.current);
    scrollLockTimerRef.current = window.setTimeout(() => {
      scrollLockRef.current = null;
      scrollLockTimerRef.current = null;
    }, 120);
  };

  const handleEditorScroll = useCallback(
    (ratio: number) => {
      if (!syncScroll || viewMode !== "split" || scrollLockRef.current === "preview") return;
      const preview = previewRef.current;
      if (!preview) return;
      const max = preview.scrollHeight - preview.clientHeight;
      if (max <= 0) return;
      lockScroll("editor");
      preview.scrollTop = ratio * max;
    },
    [syncScroll, viewMode],
  );

  const handlePreviewScroll = useCallback(() => {
    if (!syncScroll || viewMode !== "split" || scrollLockRef.current === "editor") return;
    const preview = previewRef.current;
    const editorScroller = editorRef.current?.getScrollElement();
    if (!preview || !editorScroller) return;
    const previewMax = preview.scrollHeight - preview.clientHeight;
    const editorMax = editorScroller.scrollHeight - editorScroller.clientHeight;
    if (previewMax <= 0 || editorMax <= 0) return;
    lockScroll("preview");
    editorScroller.scrollTop = (preview.scrollTop / previewMax) * editorMax;
  }, [syncScroll, viewMode]);

  const startSplitDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const container = bodyRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    setDraggingSplit(true);

    const onMove = (ev: PointerEvent) => {
      const nextRatio = (ev.clientX - rect.left) / rect.width;
      setSplitRatio(nextRatio);
    };
    const onUp = () => {
      setDraggingSplit(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleDragEnter = (event: ReactDragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  };

  const handleDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>) => {
    event.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    if (event.dataTransfer?.files?.length) {
      void handleFiles(event.dataTransfer.files);
    }
  };

  const viewModes: { id: MarkdownViewMode; label: string; icon: typeof Columns2 }[] = [
    { id: "edit", label: "编辑", icon: FileCode2 },
    { id: "split", label: "分栏", icon: Columns2 },
    { id: "preview", label: "预览", icon: Eye },
  ];

  const confirmMessage =
    pendingAction?.kind === "new"
      ? "当前文档有未保存的修改，新建将清空当前内容，是否继续？"
      : pendingAction?.kind === "open"
        ? "当前文档有未保存的修改，打开新文件将覆盖当前内容，是否继续？"
        : `当前文档有未保存的修改，导入「${pendingAction?.fileName ?? ""}」将覆盖当前内容，是否继续？`;

  return (
    <section
      ref={workspaceRef}
      className={cx("markdown-workspace", leaving && "is-leaving", draggingSplit && "is-resizing")}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onSlideEnd?.();
      }}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <header className="md-ws-header">
        <div className="md-ws-left">
          <FileText size={18} className="md-ws-icon" />
          <h1 className="md-ws-title">Markdown</h1>
          <span className="md-ws-sep" aria-hidden="true" />
          <div className="md-file-meta" title={filePath ?? "尚未保存到本地，保存时可选择位置"}>
            <span className="md-file-name">{fileName}</span>
            {dirty && (
              <span className="md-dirty-tag">
                <span className="md-dirty-dot" />
                未保存
              </span>
            )}
            {savedNotice && (
              <span className="md-saved-tag">
                <Check size={12} />
                {savedNotice}
              </span>
            )}
          </div>
        </div>

        <div className="md-ws-actions">
          <button type="button" className="md-action-btn" title="新建" aria-label="新建" onClick={requestNew}>
            <FilePlus2 size={15} />
          </button>
          <button type="button" className="md-action-btn" title="打开文件" aria-label="打开文件" onClick={requestOpen}>
            <FolderOpen size={15} />
          </button>
          <button
            type="button"
            className="md-action-btn"
            title="另存为 (Shift+Cmd/Ctrl+S)"
            aria-label="另存为"
            disabled={saving}
            onClick={() => void performSaveAs()}
          >
            <SaveAll size={15} />
          </button>
          <button
            type="button"
            className="md-action-btn is-primary"
            title={saving ? "保存中..." : "保存 (Cmd/Ctrl+S)"}
            aria-label="保存"
            disabled={saving}
            onClick={() => void performSave()}
          >
            <Save size={15} />
          </button>
          <IconButton label="关闭 Markdown 编辑器" icon={<X size={16} />} onClick={onClose} />
        </div>
      </header>

      <div className="md-toolbar">
        <div className="md-format-group" role="toolbar" aria-label="Markdown 格式工具栏">
          <button
            type="button"
            className="md-tool-btn"
            title="一级标题"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.prefixLines("# ")}
          >
            <Heading1 size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="二级标题"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.prefixLines("## ")}
          >
            <Heading2 size={14} />
          </button>
          <span className="md-tool-divider" />
          <button
            type="button"
            className="md-tool-btn"
            title="加粗"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.wrapSelection("**", "**", "粗体文本")}
          >
            <Bold size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="斜体"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.wrapSelection("*", "*", "斜体文本")}
          >
            <Italic size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="删除线"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.wrapSelection("~~", "~~", "删除文本")}
          >
            <Strikethrough size={14} />
          </button>
          <span className="md-tool-divider" />
          <button
            type="button"
            className="md-tool-btn"
            title="行内代码"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.wrapSelection("`", "`", "code")}
          >
            <Code size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="代码块"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.insertBlock("```\n\n```\n")}
          >
            <FileCode2 size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="引用"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.prefixLines("> ")}
          >
            <Quote size={14} />
          </button>
          <span className="md-tool-divider" />
          <button
            type="button"
            className="md-tool-btn"
            title="无序列表"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.prefixLines("- ")}
          >
            <List size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="任务列表"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.prefixLines("- [ ] ")}
          >
            <ListChecks size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="链接"
            disabled={viewMode === "preview"}
            onClick={() => editorRef.current?.wrapSelection("[", "](https://)", "链接文字")}
          >
            <Link2 size={14} />
          </button>
          <button
            type="button"
            className="md-tool-btn"
            title="表格"
            disabled={viewMode === "preview"}
            onClick={() =>
              editorRef.current?.insertBlock("| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n")
            }
          >
            <Table size={14} />
          </button>
        </div>

        <div className="md-toolbar-right">
          <span className="md-stats">
            {stats.lines} 行 · {stats.chars} 字
          </span>
          {viewMode === "split" && (
            <button
              type="button"
              className={cx("md-sync-btn", syncScroll && "is-active")}
              title={syncScroll ? "已开启左右同步滚动" : "点击开启左右同步滚动"}
              aria-label={syncScroll ? "关闭左右同步滚动" : "开启左右同步滚动"}
              onClick={toggleSyncScroll}
            >
              {syncScroll ? <Lock size={13} /> : <Unlock size={13} />}
            </button>
          )}
          <div className="md-mode-group" role="group" aria-label="视图模式">
            {viewModes.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={cx("md-mode-btn", viewMode === id && "is-active")}
                title={label}
                aria-label={label}
                onClick={() => setViewMode(id)}
              >
                <Icon size={14} />
              </button>
            ))}
          </div>
        </div>
      </div>

      <div ref={bodyRef} className={cx("md-body", `mode-${viewMode}`)}>
        {viewMode !== "preview" && (
          <div
            className="md-editor-pane"
            style={viewMode === "split" ? { flex: `0 0 ${(splitRatio * 100).toFixed(3)}%` } : undefined}
          >
            <CodeMirrorEditor
              ref={editorRef}
              value={content}
              onChange={setContent}
              onSave={() => void performSave()}
              onFileDrop={(files) => {
                dragDepthRef.current = 0;
                setDragOver(false);
                void handleFiles(files);
              }}
              onScroll={handleEditorScroll}
            />
          </div>
        )}

        {viewMode === "split" && (
          <div
            className={cx("md-splitter", draggingSplit && "is-active")}
            role="separator"
            aria-orientation="vertical"
            aria-label="调整左右分栏宽度"
            aria-valuenow={Math.round(splitRatio * 100)}
            aria-valuemin={20}
            aria-valuemax={80}
            tabIndex={0}
            title="拖动调整左右宽度，双击恢复 50 / 50"
            onPointerDown={startSplitDrag}
            onDoubleClick={() => setSplitRatio(0.5)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                setSplitRatio(splitRatio - 0.02);
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setSplitRatio(splitRatio + 0.02);
              } else if (e.key === "Enter") {
                setSplitRatio(0.5);
              }
            }}
          />
        )}

        {viewMode !== "edit" && (
          <div ref={previewRef} className="md-preview-pane" onScroll={handlePreviewScroll}>
            {deferredContent.trim() ? (
              <div className="md-preview-content">
                <Markdown basePath={basePath}>{deferredContent}</Markdown>
              </div>
            ) : (
              <div className="md-preview-empty">
                <Eye size={22} className="md-preview-empty-icon" />
                <div className="md-preview-empty-title">实时预览</div>
                <div className="md-preview-empty-desc">在左侧输入 Markdown 语法，或直接将 .md 文件拖入此处</div>
              </div>
            )}
          </div>
        )}
      </div>

      {dragOver && (
        <div className="md-drop-overlay" aria-hidden="true">
          <div className="md-drop-card">
            <Upload size={26} className="md-drop-icon" />
            <div className="md-drop-title">释放以导入 Markdown 文件</div>
            <div className="md-drop-sub">支持 .md / .markdown / .mdx / .txt</div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingAction !== null}
        title="放弃未保存的修改？"
        confirmLabel="继续"
        onConfirm={confirmPending}
        onCancel={() => setPendingAction(null)}
      >
        {confirmMessage}
      </ConfirmDialog>
    </section>
  );
}
