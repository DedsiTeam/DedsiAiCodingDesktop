import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckSquare,
  Folder,
  FolderOpen,
  FolderPlus,
  Layers,
  LayoutTemplate,
  Pencil,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { backend, type CanvasTemplateRecord } from "../backend";
import { Button, ConfirmDialog, Dialog, EmptyState, IconButton, Input, Select, Textarea, cx } from "../ui";
import { BUILTIN_TEMPLATES } from "./templates";
import { createElementId, formatCanvasTime, type CanvasDocument, type CanvasElement, type CanvasFolder } from "./types";

interface CanvasListProps {
  onOpenCanvas: (doc: CanvasDocument) => void;
  onCloseWorkspace: () => void;
}

export function CanvasList({ onOpenCanvas, onCloseWorkspace }: CanvasListProps) {
  const [folders, setFolders] = useState<CanvasFolder[]>([]);
  const [canvases, setCanvases] = useState<CanvasDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFolder, setSelectedFolder] = useState<string>("__all__"); // __all__ | __none__ | folderId
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchMode, setBatchMode] = useState(false);

  // Dialog states
  const [canvasDialog, setCanvasDialog] = useState<{
    open: boolean;
    doc: CanvasDocument | null;
    title: string;
    description: string;
    folderId: string;
  }>({ open: false, doc: null, title: "", description: "", folderId: "" });

  const [folderDialog, setFolderDialog] = useState<{
    open: boolean;
    folder: CanvasFolder | null;
    parentId: string | null;
    name: string;
  }>({ open: false, folder: null, parentId: null, name: "" });

  const [confirmDeleteCanvases, setConfirmDeleteCanvases] = useState<string[] | null>(null);
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState<CanvasFolder | null>(null);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [customTemplates, setCustomTemplates] = useState<CanvasTemplateRecord[]>([]);
  const [creatingFromTemplate, setCreatingFromTemplate] = useState(false);

  const openTemplateGallery = async () => {
    setTemplateModalOpen(true);
    try {
      const list = await backend.canvasListTemplates();
      setCustomTemplates(list);
    } catch {
      setCustomTemplates([]);
    }
  };

  const cloneTemplateItems = (rawItems: CanvasElement[]): CanvasElement[] => {
    const idMap = new Map<string, string>();
    const nodes = rawItems.filter((i) => i.kind !== "arrow").map((n) => {
      const nid = createElementId();
      idMap.set(n.id, nid);
      return { ...n, id: nid };
    });
    const arrows = rawItems
      .filter((i) => i.kind === "arrow")
      .map((a) => ({
        ...a,
        id: createElementId(),
        from: a.from ? (idMap.get(a.from) ?? a.from) : null,
        to: a.to ? (idMap.get(a.to) ?? a.to) : null,
      }));
    return [...nodes, ...arrows];
  };

  const createCanvasFromTemplate = async (name: string, description: string, rawItems: CanvasElement[]) => {
    if (creatingFromTemplate) return;
    setCreatingFromTemplate(true);
    try {
      const folderId = selectedFolder !== "__all__" && selectedFolder !== "__none__" ? selectedFolder : null;
      const newId = await backend.canvasSave(null, name, description, folderId);
      const items = cloneTemplateItems(rawItems);
      await backend.canvasSaveContent(newId, { x: 0, y: 0, zoom: 1 }, items);
      setTemplateModalOpen(false);
      await load();
      const folderName = folderId ? folders.find((f) => f.id === folderId)?.name ?? null : null;
      onOpenCanvas({
        id: newId,
        title: name,
        description,
        updatedAt: Date.now(),
        folderId,
        folderName,
      });
    } finally {
      setCreatingFromTemplate(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const [fList, cList] = await Promise.all([backend.canvasListFolders(), backend.canvasList()]);
      setFolders(fList);
      setCanvases(cList);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const folderDescendants = useCallback(
    (rootId: string): string[] => {
      const result: string[] = [rootId];
      const queue = [rootId];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const f of folders) {
          if (f.parentId === cur) {
            result.push(f.id);
            queue.push(f.id);
          }
        }
      }
      return result;
    },
    [folders],
  );

  const filteredCanvases = useMemo(() => {
    const q = query.trim().toLowerCase();
    const allowedFolders =
      selectedFolder !== "__all__" && selectedFolder !== "__none__"
        ? new Set(folderDescendants(selectedFolder))
        : null;

    return canvases.filter((doc) => {
      if (selectedFolder === "__none__" && doc.folderId) return false;
      if (allowedFolders && (!doc.folderId || !allowedFolders.has(doc.folderId))) return false;
      if (q) {
        const hay = `${doc.title}\n${doc.description}\n${doc.folderName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [canvases, selectedFolder, query, folderDescendants]);

  const uncategorizedCount = useMemo(() => canvases.filter((c) => !c.folderId).length, [canvases]);

  const openCreateCanvas = () => {
    const defaultFolder = selectedFolder !== "__all__" && selectedFolder !== "__none__" ? selectedFolder : "";
    setCanvasDialog({ open: true, doc: null, title: "", description: "", folderId: defaultFolder });
  };

  const openEditCanvas = (doc: CanvasDocument) => {
    setCanvasDialog({
      open: true,
      doc,
      title: doc.title,
      description: doc.description,
      folderId: doc.folderId ?? "",
    });
  };

  const saveCanvasDialog = async () => {
    const title = canvasDialog.title.trim();
    if (!title) return;
    const isNew = !canvasDialog.doc;
    const description = canvasDialog.description.trim();
    const folderId = canvasDialog.folderId || null;
    const id = await backend.canvasSave(
      canvasDialog.doc?.id ?? null,
      title,
      description,
      folderId,
    );
    setCanvasDialog((s) => ({ ...s, open: false }));
    if (isNew) {
      const folderName = folderId ? folders.find((f) => f.id === folderId)?.name ?? null : null;
      onOpenCanvas({
        id,
        title,
        description,
        updatedAt: Date.now(),
        folderId,
        folderName,
      });
      return;
    }
    await load();
  };

  const saveFolderDialog = async () => {
    if (!folderDialog.name.trim()) return;
    await backend.canvasSaveFolder(
      folderDialog.folder?.id ?? null,
      folderDialog.name.trim(),
      folderDialog.folder ? folderDialog.folder.parentId : folderDialog.parentId,
    );
    setFolderDialog((s) => ({ ...s, open: false }));
    await load();
  };

  const handleDeleteCanvases = async () => {
    if (!confirmDeleteCanvases?.length) return;
    await backend.canvasDeleteMany(confirmDeleteCanvases);
    setConfirmDeleteCanvases(null);
    setSelectedIds(new Set());
    setBatchMode(false);
    await load();
  };

  const handleDeleteFolder = async () => {
    if (!confirmDeleteFolder) return;
    const ids = folderDescendants(confirmDeleteFolder.id);
    await backend.canvasDeleteFolderCascade(ids);
    if (ids.includes(selectedFolder)) setSelectedFolder("__all__");
    setConfirmDeleteFolder(null);
    await load();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderFolderTree = (parentId: string | null, depth: number): React.ReactNode => {
    const children = folders.filter((f) => (f.parentId ?? null) === parentId);
    return children.map((folder) => {
      const active = selectedFolder === folder.id;
      return (
        <div key={folder.id}>
          <div
            className={cx("canvas-folder-item", active && "is-active")}
            style={{ paddingLeft: 12 + depth * 16 }}
            onClick={() => setSelectedFolder(folder.id)}
          >
            {active ? <FolderOpen size={14} /> : <Folder size={14} />}
            <span className="canvas-folder-name">{folder.name}</span>
            <span className="canvas-folder-count">{folder.canvasCount}</span>
            <div className="canvas-folder-ops" onClick={(e) => e.stopPropagation()}>
              <IconButton
                size="sm"
                label="新建子文件夹"
                icon={<FolderPlus size={12} />}
                onClick={() => setFolderDialog({ open: true, folder: null, parentId: folder.id, name: "" })}
              />
              <IconButton
                size="sm"
                label="重命名"
                icon={<Pencil size={12} />}
                onClick={() => setFolderDialog({ open: true, folder, parentId: folder.parentId, name: folder.name })}
              />
              <IconButton
                size="sm"
                label="删除文件夹"
                icon={<Trash2 size={12} />}
                onClick={() => setConfirmDeleteFolder(folder)}
              />
            </div>
          </div>
          {renderFolderTree(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="canvas-list-shell">
      <aside className="canvas-folder-side">
        <div className="canvas-side-head">
          <span className="canvas-side-title">文件夹</span>
          <IconButton
            size="sm"
            label="新建文件夹"
            icon={<FolderPlus size={14} />}
            onClick={() => setFolderDialog({ open: true, folder: null, parentId: null, name: "" })}
          />
        </div>
        <div className="canvas-folder-tree">
          <div
            className={cx("canvas-folder-item", selectedFolder === "__all__" && "is-active")}
            onClick={() => setSelectedFolder("__all__")}
          >
            <Layers size={14} />
            <span className="canvas-folder-name">全部画布</span>
            <span className="canvas-folder-count">{canvases.length}</span>
          </div>
          <div
            className={cx("canvas-folder-item", selectedFolder === "__none__" && "is-active")}
            onClick={() => setSelectedFolder("__none__")}
          >
            <Folder size={14} />
            <span className="canvas-folder-name">未分类</span>
            <span className="canvas-folder-count">{uncategorizedCount}</span>
          </div>
          {renderFolderTree(null, 0)}
        </div>
      </aside>

      <div className="canvas-list-main">
        <header className="canvas-list-header">
          <div className="canvas-list-header-left">
            <Layers size={18} className="canvas-header-icon" />
            <h1 className="canvas-list-title">无限画布</h1>
            <span className="canvas-list-sub">{filteredCanvases.length} 张画布</span>
          </div>
          <div className="canvas-list-header-actions">
            <div className="canvas-search">
              <Search size={14} className="canvas-search-icon" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="按名称或描述搜索…"
              />
            </div>
            {batchMode ? (
              <>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={selectedIds.size === 0}
                  onClick={() => setConfirmDeleteCanvases(Array.from(selectedIds))}
                >
                  删除已选 ({selectedIds.size})
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setBatchMode(false);
                    setSelectedIds(new Set());
                  }}
                >
                  取消多选
                </Button>
              </>
            ) : (
              canvases.length > 0 && (
                <Button size="sm" onClick={() => setBatchMode(true)}>
                  批量管理
                </Button>
              )
            )}
            <Button icon={<LayoutTemplate size={14} />} onClick={() => void openTemplateGallery()}>
              从模板新建
            </Button>
            <Button variant="primary" icon={<Plus size={14} />} onClick={openCreateCanvas}>
              新建画布
            </Button>
            <IconButton label="关闭无限画布" icon={<X size={16} />} onClick={onCloseWorkspace} />
          </div>
        </header>

        <div className="canvas-grid-wrap">
          {loading ? (
            <div className="canvas-empty-wrap">加载中…</div>
          ) : filteredCanvases.length === 0 ? (
            <div className="canvas-empty-wrap">
              <EmptyState
                icon={<Layers size={32} />}
                title={query.trim() ? "没有匹配的画布" : "还没有画布"}
                description={query.trim() ? "试试调整搜索关键词或切换文件夹" : "新建一张无限画布，开始流程图、白板或 DDD 领域建模。"}
              >
                {!query.trim() && (
                  <Button variant="primary" icon={<Plus size={14} />} onClick={openCreateCanvas}>
                    新建画布
                  </Button>
                )}
              </EmptyState>
            </div>
          ) : (
            <div className="canvas-card-grid">
              {filteredCanvases.map((doc) => {
                const checked = selectedIds.has(doc.id);
                return (
                  <article
                    key={doc.id}
                    className={cx("canvas-card", checked && "is-checked")}
                    onClick={() => {
                      if (batchMode) toggleSelect(doc.id);
                      else onOpenCanvas(doc);
                    }}
                  >
                    <div className="canvas-card-head">
                      {batchMode && (
                        <span className="canvas-card-check">
                          {checked ? <CheckSquare size={15} /> : <Square size={15} />}
                        </span>
                      )}
                      <h3 className="canvas-card-title">{doc.title}</h3>
                      {!batchMode && (
                        <div className="canvas-card-ops" onClick={(e) => e.stopPropagation()}>
                          <IconButton
                            size="sm"
                            label="编辑信息"
                            icon={<Pencil size={13} />}
                            onClick={() => openEditCanvas(doc)}
                          />
                          <IconButton
                            size="sm"
                            label="删除画布"
                            icon={<Trash2 size={13} />}
                            onClick={() => setConfirmDeleteCanvases([doc.id])}
                          />
                        </div>
                      )}
                    </div>
                    <p className="canvas-card-desc">{doc.description || "暂无描述"}</p>
                    <div className="canvas-card-foot">
                      {doc.folderName && <span className="canvas-card-folder">{doc.folderName}</span>}
                      <div className="spacer" />
                      <span className="canvas-card-time">{formatCanvasTime(doc.updatedAt)}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Canvas Dialog */}
      <Dialog
        open={canvasDialog.open}
        onClose={() => setCanvasDialog((s) => ({ ...s, open: false }))}
        title={canvasDialog.doc ? "编辑画布信息" : "新建画布"}
        width={440}
        footer={
          <>
            <Button onClick={() => setCanvasDialog((s) => ({ ...s, open: false }))}>取消</Button>
            <Button variant="primary" disabled={!canvasDialog.title.trim()} onClick={() => void saveCanvasDialog()}>
              保存
            </Button>
          </>
        }
      >
        <div className="todo-form">
          <label className="todo-field">
            <span className="todo-field-label">画布名称</span>
            <Input
              autoFocus
              value={canvasDialog.title}
              onChange={(e) => setCanvasDialog((s) => ({ ...s, title: e.target.value }))}
              placeholder="例如：订单系统 DDD 建模"
              onKeyDown={(e) => {
                if (e.key === "Enter") void saveCanvasDialog();
              }}
            />
          </label>
          <label className="todo-field">
            <span className="todo-field-label">所属文件夹</span>
            <Select
              label="所属文件夹"
              value={canvasDialog.folderId}
              onChange={(val) => setCanvasDialog((s) => ({ ...s, folderId: val }))}
              options={[
                { value: "", label: "未分类" },
                ...folders.map((f) => ({ value: f.id, label: f.name })),
              ]}
            />
          </label>
          <label className="todo-field">
            <span className="todo-field-label">描述（可选）</span>
            <Textarea
              rows={3}
              value={canvasDialog.description}
              onChange={(e) => setCanvasDialog((s) => ({ ...s, description: e.target.value }))}
              placeholder="补充画布用途或背景说明…"
            />
          </label>
        </div>
      </Dialog>

      {/* Create / Rename Folder Dialog */}
      <Dialog
        open={folderDialog.open}
        onClose={() => setFolderDialog((s) => ({ ...s, open: false }))}
        title={folderDialog.folder ? "重命名文件夹" : folderDialog.parentId ? "新建子文件夹" : "新建文件夹"}
        width={380}
        footer={
          <>
            <Button onClick={() => setFolderDialog((s) => ({ ...s, open: false }))}>取消</Button>
            <Button variant="primary" disabled={!folderDialog.name.trim()} onClick={() => void saveFolderDialog()}>
              保存
            </Button>
          </>
        }
      >
        <label className="todo-field">
          <span className="todo-field-label">文件夹名称</span>
          <Input
            autoFocus
            value={folderDialog.name}
            onChange={(e) => setFolderDialog((s) => ({ ...s, name: e.target.value }))}
            placeholder="输入文件夹名称…"
            onKeyDown={(e) => {
              if (e.key === "Enter") void saveFolderDialog();
            }}
          />
        </label>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmDeleteCanvases)}
        title="确认删除画布？"
        confirmLabel="删除"
        onCancel={() => setConfirmDeleteCanvases(null)}
        onConfirm={() => void handleDeleteCanvases()}
      >
        将永久删除选中的 {confirmDeleteCanvases?.length ?? 0} 张画布及其全部元素，无法恢复。
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(confirmDeleteFolder)}
        title="确认删除文件夹？"
        confirmLabel="全部删除"
        onCancel={() => setConfirmDeleteFolder(null)}
        onConfirm={() => void handleDeleteFolder()}
      >
        {confirmDeleteFolder
          ? `将连同删除文件夹「${confirmDeleteFolder.name}」及其所有子文件夹和画布，无法恢复。`
          : ""}
      </ConfirmDialog>

      <Dialog
        open={templateModalOpen}
        onClose={() => setTemplateModalOpen(false)}
        title="从模板新建画布"
        width={640}
        footer={<Button onClick={() => setTemplateModalOpen(false)}>关闭</Button>}
      >
        <div className="canvas-tpl-gallery">
          <div className="canvas-tpl-section-title">内置架构与规划模板</div>
          <div className="canvas-tpl-grid">
            {BUILTIN_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="canvas-tpl-card"
                disabled={creatingFromTemplate}
                onClick={() => void createCanvasFromTemplate(tpl.name, tpl.description, tpl.build())}
              >
                <div className="canvas-tpl-card-head">
                  <strong>{tpl.name}</strong>
                  <span className="canvas-tpl-tag">{tpl.category}</span>
                </div>
                <p>{tpl.description}</p>
              </button>
            ))}
          </div>

          <div className="canvas-tpl-section-title" style={{ marginTop: 16 }}>
            我的自定义模板 ({customTemplates.length})
          </div>
          {customTemplates.length === 0 ? (
            <div className="canvas-tpl-empty">
              暂无自定义模板。在画布编辑器右上角点击「存为模板」即可保存当前画布。
            </div>
          ) : (
            <div className="canvas-tpl-grid">
              {customTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="canvas-tpl-card"
                  onClick={() =>
                    void createCanvasFromTemplate(
                      tpl.name,
                      tpl.description,
                      (tpl.items as CanvasElement[]) ?? [],
                    )
                  }
                >
                  <div className="canvas-tpl-card-head">
                    <strong>{tpl.name}</strong>
                    <IconButton
                      size="sm"
                      label="删除模板"
                      icon={<Trash2 size={12} />}
                      onClick={(e) => {
                        e.stopPropagation();
                        void backend.canvasDeleteTemplate(tpl.id).then(() => {
                          setCustomTemplates((prev) => prev.filter((item) => item.id !== tpl.id));
                        });
                      }}
                    />
                  </div>
                  <p>{tpl.description || `包含 ${(tpl.items as CanvasElement[]).filter((i) => i.kind !== "arrow").length} 个元素`}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}
