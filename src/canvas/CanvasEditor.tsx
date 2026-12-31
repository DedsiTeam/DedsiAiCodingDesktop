import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignCenter,
  AlignHorizontalDistributeCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignLeft,
  AlignRight,
  AlignVerticalDistributeCenter,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowLeft,
  ArrowRight,
  Bold,
  BookmarkPlus,
  Box,
  Boxes,
  BringToFront,
  Check,
  Code2,
  Copy,
  Download,
  FileCode2,
  Group,
  Hand,
  ImagePlus,
  Layers,
  ListTodo,
  Lock,
  Map as MapIcon,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  SendToBack,
  Shapes,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Unlock,
  X,
} from "lucide-react";
import { backend, type TodoItemRecord } from "../backend";
import { TodoDetailDialog, TodoEditorDialog } from "../todos/TodoDialogs";
import { PRIORITY_LABEL, STATUS_LABEL, type TodoPriority, type TodoStatus } from "../todos/types";
import "../todos/TodoWorkspace.css";
import { Button, ConfirmDialog, Dialog, IconButton, Input, Textarea, cx } from "../ui";
import { CanvasNodeView } from "./CanvasNodeView";
import { CONTAINER_DEFS, type ContainerDef } from "./containers";
import { DDD_DEFS, buildCompleteDddModel, type DddNodeDef } from "./ddd";
import { buildAnimatedHtml, renderCanvasToPngBase64 } from "./export";
import { MermaidDialog } from "./MermaidDialog";
import { parseMermaidToCanvas } from "./mermaid";
import { ALL_SHAPES, buildShapeSvgPath, getShape, type ShapeDef } from "./shapes";
import {
  NOTE_COLORS,
  STROKE_COLORS,
  buildConnectorGeometry,
  createElementId,
  distToArrow,
  getArrowGeometry,
  getNearestPort,
  getPortPoint,
  resolveColors,
  type AnchorPort,
  type ArrowRoute,
  type CanvasDocument,
  type CanvasElement,
  type CanvasView,
  type ResizeHandleDir,
} from "./types";

type Tool = "select" | "hand" | "note" | "text" | "rect" | "arrow";
type DrawerKind = "shapes" | "todos" | null;
type PopupKind = "containers" | "ddd" | "spacing" | "export" | null;

interface CanvasEditorProps {
  doc: CanvasDocument;
  onBack: () => void;
}

interface GuideLine {
  orientation: "v" | "h";
  pos: number;
}

interface DraftArrow {
  fromId: string;
  fromPort: AnchorPort;
  cursorX: number;
  cursorY: number;
  targetId: string | null;
  targetPort: AnchorPort | null;
}

interface ContextMenuState {
  x: number;
  y: number;
  worldX: number;
  worldY: number;
  targetId: string | null;
}

const MAX_HISTORY = 80;

function sanitizeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, "_").trim();
  return clean || "canvas";
}

export function CanvasEditor({ doc, onBack }: CanvasEditorProps) {
  const [items, setItems] = useState<CanvasElement[]>([]);
  const [view, setView] = useState<CanvasView>({ x: 0, y: 0, zoom: 1 });
  const [stageSize, setStageSize] = useState({ width: 1000, height: 680 });
  const [loaded, setLoaded] = useState(false);
  const [tool, setTool] = useState<Tool>("select");
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [popup, setPopup] = useState<PopupKind>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [arrowStartId, setArrowStartId] = useState<string | null>(null);
  const [draftArrow, setDraftArrow] = useState<DraftArrow | null>(null);
  const [guides, setGuides] = useState<GuideLine[]>([]);
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [spaceDown, setSpaceDown] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [showMinimap, setShowMinimap] = useState(true);
  const [mermaidOpen, setMermaidOpen] = useState(false);
  const [templateDialog, setTemplateDialog] = useState<{ open: boolean; name: string; description: string }>({
    open: false,
    name: "",
    description: "",
  });

  // Save state
  const [saveState, setSaveState] = useState<"saved" | "saving" | "dirty" | "error">("saved");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // History (80 steps)
  const historyRef = useRef<CanvasElement[][]>([]);
  const redoRef = useRef<CanvasElement[][]>([]);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  // Clipboard
  const clipboardRef = useRef<CanvasElement[]>([]);

  // Drawers state
  const [shapeSearch, setShapeSearch] = useState("");
  const [todos, setTodos] = useState<TodoItemRecord[]>([]);
  const [todoFilter, setTodoFilter] = useState<"all" | "pending" | "done">("pending");
  const [spacingGap, setSpacingGap] = useState("24");
  const [viewingTodo, setViewingTodo] = useState<TodoItemRecord | null>(null);
  const [editingTodo, setEditingTodo] = useState<TodoItemRecord | null>(null);
  const [confirmDeleteTodo, setConfirmDeleteTodo] = useState<TodoItemRecord | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<CanvasElement[]>(items);
  itemsRef.current = items;
  const viewRef = useRef<CanvasView>(view);
  viewRef.current = view;
  const loadedRef = useRef(false);
  const todoDialogOpenRef = useRef(false);
  todoDialogOpenRef.current = Boolean(viewingTodo || editingTodo || confirmDeleteTodo || mermaidOpen || templateDialog.open);
  const saveTimerRef = useRef<number | null>(null);

  const flashStatus = useCallback((msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg((cur) => (cur === msg ? null : cur)), 2000);
  }, []);

  // Track stage size for contextual toolbar clamping & minimap
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Persistence
  const saveNow = useCallback(async () => {
    if (!loadedRef.current) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setSaveState("saving");
    try {
      await backend.canvasSaveContent(doc.id, viewRef.current, itemsRef.current);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, [doc.id]);

  const scheduleSave = useCallback(() => {
    setSaveState("dirty");
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void saveNow();
    }, 700);
  }, [saveNow]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        void backend.canvasSaveContent(doc.id, viewRef.current, itemsRef.current);
      }
    };
  }, [doc.id]);

  // Load content & sync linked Todo cards in parallel
  useEffect(() => {
    let alive = true;
    loadedRef.current = false;
    setLoaded(false);
    Promise.all([
      backend.canvasLoadContent(doc.id),
      backend.todoList().catch(() => [] as TodoItemRecord[]),
    ])
      .then(([res, todoList]) => {
        if (!alive) return;
        setTodos(todoList);
        const todoById = new Map(todoList.map((t) => [t.id, t]));
        let syncedAny = false;
        const loadedItems = ((res.items as CanvasElement[]) ?? []).map((el) => {
          if (el.kind !== "todo" || !el.todoId) return el;
          const todo = todoById.get(el.todoId);
          if (!todo) return el;
          const nextTitle = todo.title;
          const nextStatusLabel = STATUS_LABEL[todo.status];
          const nextPriorityLabel = PRIORITY_LABEL[todo.priority];
          if (
            el.todoTitle !== nextTitle ||
            el.text !== nextTitle ||
            el.todoStatusLabel !== nextStatusLabel ||
            el.todoPriorityLabel !== nextPriorityLabel
          ) {
            syncedAny = true;
            return {
              ...el,
              todoTitle: nextTitle,
              text: nextTitle,
              todoStatusLabel: nextStatusLabel,
              todoPriorityLabel: nextPriorityLabel,
            };
          }
          return el;
        });
        const nextView = res.view ?? { x: 0, y: 0, zoom: 1 };
        itemsRef.current = loadedItems;
        viewRef.current = nextView;
        setItems(loadedItems);
        setView(nextView);
        historyRef.current = [];
        redoRef.current = [];
        setHistoryMeta({ canUndo: false, canRedo: false });
        loadedRef.current = true;
        setLoaded(true);
        if (syncedAny) {
          scheduleSave();
        } else {
          setSaveState("saved");
        }
      })
      .catch(() => {
        if (!alive) return;
        setSaveState("error");
        loadedRef.current = true;
        setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [doc.id, scheduleSave]);

  // Load todos when todo drawer opens
  const loadTodos = useCallback(async () => {
    try {
      const list = await backend.todoList();
      setTodos(list);
    } catch {
      setTodos([]);
    }
  }, []);

  useEffect(() => {
    if (drawer === "todos") void loadTodos();
  }, [drawer, loadTodos]);

  const pushHistory = useCallback((snapshot: CanvasElement[]) => {
    const stack = historyRef.current;
    stack.push(snapshot);
    if (stack.length > MAX_HISTORY) stack.shift();
    redoRef.current = [];
    setHistoryMeta({ canUndo: stack.length > 0, canRedo: false });
  }, []);

  const commitItems = useCallback(
    (updater: (prev: CanvasElement[]) => CanvasElement[], recordHistory = true) => {
      setItems((prev) => {
        if (recordHistory) pushHistory(prev);
        const next = updater(prev);
        itemsRef.current = next;
        return next;
      });
      scheduleSave();
    },
    [pushHistory, scheduleSave],
  );

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    redoRef.current.push(itemsRef.current);
    setItems(prev);
    itemsRef.current = prev;
    setSelectedIds(new Set());
    setHistoryMeta({ canUndo: historyRef.current.length > 0, canRedo: redoRef.current.length > 0 });
    scheduleSave();
  }, [scheduleSave]);

  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(itemsRef.current);
    setItems(next);
    itemsRef.current = next;
    setSelectedIds(new Set());
    setHistoryMeta({ canUndo: historyRef.current.length > 0, canRedo: redoRef.current.length > 0 });
    scheduleSave();
  }, [scheduleSave]);

  // Coordinate conversions
  const screenToWorld = useCallback((clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const v = viewRef.current;
    return {
      x: (clientX - rect.left - v.x) / v.zoom,
      y: (clientY - rect.top - v.y) / v.zoom,
    };
  }, []);

  const viewportCenterWorld = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return { x: 200, y: 200 };
    const v = viewRef.current;
    return {
      x: (rect.width / 2 - v.x) / v.zoom,
      y: (rect.height / 2 - v.y) / v.zoom,
    };
  }, []);

  const nextTopZ = useCallback(() => {
    const max = itemsRef.current.reduce((m, i) => Math.max(m, i.zIndex ?? 0), 0);
    return max + 1;
  }, []);

  const nextBottomZ = useCallback(() => {
    const min = itemsRef.current
      .filter((i) => i.kind !== "arrow")
      .reduce((m, i) => Math.min(m, i.zIndex ?? 0), 0);
    return min - 1;
  }, []);

  // Fit to view
  const fitToView = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nodes = itemsRef.current.filter((i) => i.kind !== "arrow");
    if (nodes.length === 0) {
      setView({ x: 0, y: 0, zoom: 1 });
      scheduleSave();
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    const pad = 90;
    const bw = Math.max(100, maxX - minX);
    const bh = Math.max(100, maxY - minY);
    const zoom = Math.max(0.2, Math.min(1.5, Math.min((rect.width - pad * 2) / bw, (rect.height - pad * 2) / bh)));
    const x = rect.width / 2 - ((minX + maxX) / 2) * zoom;
    const y = rect.height / 2 - ((minY + maxY) / 2) * zoom;
    setView({ x, y, zoom });
    scheduleSave();
  }, [scheduleSave]);

  // Place elements
  const addElementAt = useCallback(
    (partial: Partial<CanvasElement> & { kind: CanvasElement["kind"] }, autoEdit = false) => {
      const center = viewportCenterWorld();
      const w = partial.width ?? 180;
      const h = partial.height ?? 110;
      const el: CanvasElement = {
        ...partial,
        id: partial.id ?? createElementId(),
        kind: partial.kind,
        x: partial.x ?? Math.round(center.x - w / 2),
        y: partial.y ?? Math.round(center.y - h / 2),
        width: w,
        height: h,
        text: partial.text ?? "",
        color: partial.color ?? 0,
        zIndex: partial.zIndex ?? (partial.kind === "container" ? nextBottomZ() : nextTopZ()),
      };
      commitItems((prev) => [...prev, el]);
      setSelectedIds(new Set([el.id]));
      if (autoEdit) setEditingId(el.id);
      return el;
    },
    [commitItems, nextBottomZ, nextTopZ, viewportCenterWorld],
  );

  const addShapeAt = (def: ShapeDef, worldPos?: { x: number; y: number }) => {
    addElementAt({
      kind: def.key === "ellipse" ? "ellipse" : def.key === "diamond" ? "diamond" : "rectangle",
      shapeType: def.key,
      x: worldPos ? Math.round(worldPos.x - def.defaultWidth / 2) : undefined,
      y: worldPos ? Math.round(worldPos.y - def.defaultHeight / 2) : undefined,
      width: def.defaultWidth,
      height: def.defaultHeight,
      text: "",
      fillHex: "#FFFFFF",
      borderHex: "#333333",
    });
    setTool("select");
  };

  const addContainer = (def: ContainerDef) => {
    addElementAt({
      kind: "container",
      shapeType: def.key,
      width: def.width,
      height: def.height,
      text: def.defaultTitle,
      fillHex: def.fillHex,
      borderHex: def.borderHex,
      dashed: def.key === "ddd_aggregate" || def.key === "section",
      zIndex: nextBottomZ(),
    });
    setPopup(null);
    setTool("select");
  };

  const addDddNode = (def: DddNodeDef) => {
    addElementAt({
      kind: "ddd",
      shapeType: def.key,
      width: def.width,
      height: def.height,
      text: def.defaultText,
      fillHex: "#FFFFFF",
      borderHex: def.borderHex,
    });
    setPopup(null);
    setTool("select");
  };

  const addCompleteDdd = () => {
    const center = viewportCenterWorld();
    const batch = buildCompleteDddModel(center.x, center.y, nextTopZ(), nextBottomZ());
    commitItems((prev) => [...prev, ...batch]);
    setSelectedIds(new Set(batch.map((b) => b.id)));
    setPopup(null);
    setTool("select");
    flashStatus("已生成完整领域模型");
  };

  const addImage = async () => {
    try {
      const picked = await backend.pickImage();
      if (!picked) return;
      const dataUrl = await backend.readImageDataUrl(picked);
      addElementAt({
        kind: "image",
        width: 280,
        height: 200,
        text: "",
        imagePath: dataUrl,
        borderHex: "#E0E0E0",
      });
      setTool("select");
    } catch {
      flashStatus("读取图片失败");
    }
  };

  const addTodoCardAt = (todo: TodoItemRecord, worldPos?: { x: number; y: number }) => {
    const existing = itemsRef.current.find((i) => i.kind === "todo" && i.todoId === todo.id);
    if (existing) {
      setSelectedIds(new Set([existing.id]));
      flashStatus("该待办已在画布中");
      return;
    }
    addElementAt({
      kind: "todo",
      x: worldPos ? Math.round(worldPos.x - 120) : undefined,
      y: worldPos ? Math.round(worldPos.y - 38) : undefined,
      width: 240,
      height: 76,
      text: todo.title,
      todoId: todo.id,
      todoTitle: todo.title,
      todoStatusLabel: STATUS_LABEL[todo.status],
      todoPriorityLabel: PRIORITY_LABEL[todo.priority],
    });
  };

  // Delete selected (also removes attached arrows)
  const deleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    const toRemove = new Set(selectedIds);
    for (const id of Array.from(toRemove)) {
      const el = itemsRef.current.find((i) => i.id === id);
      if (el?.locked) toRemove.delete(id);
    }
    if (toRemove.size === 0) {
      flashStatus("选中元素已锁定");
      return;
    }
    commitItems((prev) =>
      prev.filter((el) => {
        if (toRemove.has(el.id)) return false;
        if (el.kind === "arrow" && ((el.from && toRemove.has(el.from)) || (el.to && toRemove.has(el.to)))) {
          return false;
        }
        return true;
      }),
    );
    setSelectedIds(new Set());
  }, [commitItems, flashStatus, selectedIds]);

  // Copy / Paste / Duplicate
  const copySelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    const nodes = itemsRef.current.filter((i) => selectedIds.has(i.id) && i.kind !== "arrow");
    const nodeIds = new Set(nodes.map((n) => n.id));
    const arrows = itemsRef.current.filter(
      (i) => i.kind === "arrow" && i.from && i.to && nodeIds.has(i.from) && nodeIds.has(i.to),
    );
    clipboardRef.current = [...nodes, ...arrows];
    flashStatus(`已复制 ${nodes.length} 个元素`);
  }, [flashStatus, selectedIds]);

  const pasteElements = useCallback(
    (src: CanvasElement[], offset = 28) => {
      if (src.length === 0) return;
      const idMap = new Map<string, string>();
      const topZ = nextTopZ();
      const clones: CanvasElement[] = [];
      src
        .filter((i) => i.kind !== "arrow")
        .forEach((node, idx) => {
          const nid = createElementId();
          idMap.set(node.id, nid);
          clones.push({
            ...node,
            id: nid,
            x: node.x + offset,
            y: node.y + offset,
            locked: false,
            zIndex: topZ + idx,
          });
        });
      src
        .filter((i) => i.kind === "arrow")
        .forEach((arrow, idx) => {
          const nf = arrow.from ? idMap.get(arrow.from) : undefined;
          const nt = arrow.to ? idMap.get(arrow.to) : undefined;
          if (!nf || !nt) return;
          clones.push({
            ...arrow,
            id: createElementId(),
            from: nf,
            to: nt,
            zIndex: topZ + clones.length + idx,
          });
        });
      commitItems((prev) => [...prev, ...clones]);
      setSelectedIds(new Set(clones.map((c) => c.id)));
    },
    [commitItems, nextTopZ],
  );

  const pasteClipboard = useCallback(() => {
    pasteElements(clipboardRef.current, 28);
  }, [pasteElements]);

  const duplicateSelected = useCallback(() => {
    const nodes = itemsRef.current.filter((i) => selectedIds.has(i.id) && i.kind !== "arrow");
    if (nodes.length === 0) return;
    const nodeIds = new Set(nodes.map((n) => n.id));
    const arrows = itemsRef.current.filter(
      (i) => i.kind === "arrow" && i.from && i.to && nodeIds.has(i.from) && nodeIds.has(i.to),
    );
    pasteElements([...nodes, ...arrows], 28);
  }, [pasteElements, selectedIds]);

  // Alignment & Spacing
  const selectedNodes = useMemo(
    () => items.filter((i) => selectedIds.has(i.id) && i.kind !== "arrow"),
    [items, selectedIds],
  );
  const selectedElements = useMemo(() => items.filter((i) => selectedIds.has(i.id)), [items, selectedIds]);

  const alignSelected = (mode: "left" | "centerX" | "right" | "top" | "centerY" | "bottom") => {
    if (selectedNodes.length < 2) return;
    const minX = Math.min(...selectedNodes.map((n) => n.x));
    const maxX = Math.max(...selectedNodes.map((n) => n.x + n.width));
    const minY = Math.min(...selectedNodes.map((n) => n.y));
    const maxY = Math.max(...selectedNodes.map((n) => n.y + n.height));
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const ids = new Set(selectedNodes.filter((n) => !n.locked).map((n) => n.id));
    commitItems((prev) =>
      prev.map((el) => {
        if (!ids.has(el.id)) return el;
        if (mode === "left") return { ...el, x: minX };
        if (mode === "right") return { ...el, x: maxX - el.width };
        if (mode === "centerX") return { ...el, x: midX - el.width / 2 };
        if (mode === "top") return { ...el, y: minY };
        if (mode === "bottom") return { ...el, y: maxY - el.height };
        return { ...el, y: midY - el.height / 2 };
      }),
    );
  };

  const applySpacing = (axis: "h" | "v", distribute: boolean) => {
    const movable = selectedNodes.filter((n) => !n.locked);
    if (distribute && movable.length < 3) return;
    if (!distribute && movable.length < 2) return;
    const sorted = [...movable].sort((a, b) => (axis === "h" ? a.x - b.x : a.y - b.y));
    const gap = Math.max(0, Number(spacingGap) || 0);
    const updates = new Map<string, { x: number; y: number }>();

    if (distribute) {
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const totalSpan = axis === "h" ? last.x + last.width - first.x : last.y + last.height - first.y;
      const totalSize = sorted.reduce((acc, n) => acc + (axis === "h" ? n.width : n.height), 0);
      const step = (totalSpan - totalSize) / (sorted.length - 1);
      let cursor = axis === "h" ? first.x : first.y;
      for (const n of sorted) {
        updates.set(n.id, axis === "h" ? { x: cursor, y: n.y } : { x: n.x, y: cursor });
        cursor += (axis === "h" ? n.width : n.height) + step;
      }
    } else {
      let cursor = axis === "h" ? sorted[0].x : sorted[0].y;
      for (const n of sorted) {
        updates.set(n.id, axis === "h" ? { x: cursor, y: n.y } : { x: n.x, y: cursor });
        cursor += (axis === "h" ? n.width : n.height) + gap;
      }
    }

    commitItems((prev) =>
      prev.map((el) => {
        const pos = updates.get(el.id);
        return pos ? { ...el, x: pos.x, y: pos.y } : el;
      }),
    );
    setPopup(null);
  };

  // Style patch helper
  const patchSelected = (patch: Partial<CanvasElement>) => {
    if (selectedIds.size === 0) return;
    commitItems((prev) => prev.map((el) => (selectedIds.has(el.id) ? { ...el, ...patch } : el)));
  };

  const toggleGroupSelected = () => {
    if (selectedNodes.length < 2) return;
    const allGrouped = selectedNodes.every((n) => n.groupId && n.groupId === selectedNodes[0].groupId);
    const gid = allGrouped ? null : `grp_${Date.now().toString(36)}`;
    const ids = new Set(selectedNodes.map((n) => n.id));
    commitItems((prev) => prev.map((el) => (ids.has(el.id) ? { ...el, groupId: gid } : el)));
  };

  // Export PNG / HTML
  const handleExportPng = async () => {
    setPopup(null);
    if (itemsRef.current.length === 0) return;
    try {
      const target = await backend.saveFile("导出 PNG 图片", `${sanitizeFileName(doc.title)}.png`, "PNG 图片", ["png"]);
      if (!target) return;
      const base64 = await renderCanvasToPngBase64(itemsRef.current);
      await backend.canvasSaveExport(target, base64, true);
      flashStatus("已导出 PNG 图片");
    } catch (e) {
      flashStatus(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleExportHtml = async () => {
    setPopup(null);
    if (itemsRef.current.length === 0) return;
    try {
      const target = await backend.saveFile("导出动态 HTML", `${sanitizeFileName(doc.title)}.html`, "HTML 网页", ["html"]);
      if (!target) return;
      const html = buildAnimatedHtml(itemsRef.current, doc.title);
      await backend.canvasSaveExport(target, html, false);
      flashStatus("已导出动态网页");
    } catch (e) {
      flashStatus(`导出失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (todoDialogOpenRef.current) return;
      if (e.code === "Space" && !isTyping(e.target)) {
        setSpaceDown(true);
      }
      if (isTyping(e.target)) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveNow();
        flashStatus("已保存");
        return;
      }
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copySelected();
        return;
      }
      if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key === "Escape") {
        setTool("select");
        setArrowStartId(null);
        setPopup(null);
        setContextMenu(null);
        setSelectedIds(new Set());
        return;
      }
      if (e.key === "F2" && selectedIds.size === 1) {
        const only = Array.from(selectedIds)[0];
        const el = itemsRef.current.find((i) => i.id === only);
        if (el && el.kind !== "image" && el.kind !== "todo") {
          setEditingId(only);
        }
        return;
      }
      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "v") setTool("select");
        else if (k === "h") setTool("hand");
        else if (k === "n") setTool("note");
        else if (k === "t") setTool("text");
        else if (k === "r") setTool("rect");
        else if (k === "l") {
          setTool("arrow");
          setArrowStartId(null);
        } else if (k === "f") {
          fitToView();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [copySelected, deleteSelected, duplicateSelected, fitToView, flashStatus, redo, saveNow, selectedIds, undo]);

  // Paste clipboard image directly onto canvas (falls back to internal canvas clipboard)
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return Boolean(el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
    };

    const onPaste = (e: ClipboardEvent) => {
      if (todoDialogOpenRef.current || isTyping(e.target)) return;

      const clipItems = Array.from(e.clipboardData?.items ?? []);
      const imageItem = clipItems.find((it) => it.type.startsWith("image/"));
      if (imageItem) {
        const file = imageItem.getAsFile();
        if (!file) return;
        e.preventDefault();
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === "string" ? reader.result : null;
          if (!dataUrl) return;
          const img = new Image();
          img.onload = () => {
            const maxDim = 360;
            let w = img.naturalWidth || 280;
            let h = img.naturalHeight || 200;
            if (w > maxDim || h > maxDim) {
              const scale = Math.min(maxDim / w, maxDim / h);
              w = Math.max(48, Math.round(w * scale));
              h = Math.max(36, Math.round(h * scale));
            }
            addElementAt({
              kind: "image",
              width: w,
              height: h,
              text: "",
              imagePath: dataUrl,
              borderHex: "#E0E0E0",
            });
            setTool("select");
            flashStatus("已粘贴图片");
          };
          img.onerror = () => {
            flashStatus("读取图片失败");
          };
          img.src = dataUrl;
        };
        reader.onerror = () => {
          flashStatus("读取图片失败");
        };
        reader.readAsDataURL(file);
        return;
      }

      if (clipboardRef.current.length > 0) {
        e.preventDefault();
        pasteClipboard();
      }
    };

    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("paste", onPaste);
    };
  }, [addElementAt, flashStatus, pasteClipboard]);

  // Stage wheel zoom
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const v = viewRef.current;
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.max(0.15, Math.min(3.5, v.zoom * factor));
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const wx = (px - v.x) / v.zoom;
    const wy = (py - v.y) / v.zoom;
    setView({ x: px - wx * nextZoom, y: py - wy * nextZoom, zoom: nextZoom });
    scheduleSave();
  };

  // Drag-and-drop from Shape Drawer / Todo Drawer directly onto stage
  const handleStageDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const world = screenToWorld(e.clientX, e.clientY);
    const shapeKey = e.dataTransfer.getData("application/x-dedsi-shape");
    if (shapeKey) {
      addShapeAt(getShape(shapeKey), world);
      return;
    }
    const todoRaw = e.dataTransfer.getData("application/x-dedsi-todo");
    if (todoRaw) {
      try {
        const todo = JSON.parse(todoRaw) as TodoItemRecord;
        addTodoCardAt(todo, world);
      } catch {
        // ignore
      }
    }
  };

  // Stage pointer down: pan, place tool, arrow hit-test, or marquee selection
  const handleStagePointerDown = (e: React.PointerEvent) => {
    setPopup(null);
    setContextMenu(null);
    if (editingId) setEditingId(null);

    const isPan = e.button === 1 || (e.button === 0 && (spaceDown || tool === "hand"));
    if (isPan) {
      e.preventDefault();
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = viewRef.current.x;
      const origY = viewRef.current.y;
      const onMove = (ev: PointerEvent) => {
        setView((v) => ({ ...v, x: origX + (ev.clientX - startX), y: origY + (ev.clientY - startY) }));
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        scheduleSave();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      return;
    }

    if (e.button !== 0) return;
    const world = screenToWorld(e.clientX, e.clientY);

    if (tool === "note") {
      addElementAt({ kind: "note", x: world.x - 90, y: world.y - 60, width: 180, height: 120, text: "" }, true);
      setTool("select");
      return;
    }
    if (tool === "text") {
      addElementAt({ kind: "text", x: world.x - 80, y: world.y - 20, width: 180, height: 44, text: "" }, true);
      setTool("select");
      return;
    }
    if (tool === "rect") {
      addElementAt({
        kind: "rectangle",
        shapeType: "rect",
        x: world.x - 90,
        y: world.y - 50,
        width: 180,
        height: 100,
        text: "",
        fillHex: "#FFFFFF",
        borderHex: "#333333",
      });
      setTool("select");
      return;
    }

    // Check if clicked near an arrow
    const itemsMap = new Map(itemsRef.current.map((i) => [i.id, i]));
    const hitArrow = itemsRef.current.find((el) => {
      if (el.kind !== "arrow") return false;
      const geom = getArrowGeometry(el, itemsMap);
      if (!geom) return false;
      return distToArrow(world.x, world.y, geom) <= 9 / viewRef.current.zoom;
    });
    if (hitArrow) {
      setSelectedIds(new Set([hitArrow.id]));
      return;
    }

    // Marquee selection
    if (!e.shiftKey) setSelectedIds(new Set());
    const startW = world;
    setMarquee({ x1: startW.x, y1: startW.y, x2: startW.x, y2: startW.y });
    const onMove = (ev: PointerEvent) => {
      const cur = screenToWorld(ev.clientX, ev.clientY);
      setMarquee({ x1: startW.x, y1: startW.y, x2: cur.x, y2: cur.y });
      const minX = Math.min(startW.x, cur.x);
      const maxX = Math.max(startW.x, cur.x);
      const minY = Math.min(startW.y, cur.y);
      const maxY = Math.max(startW.y, cur.y);
      const hits = itemsRef.current
        .filter(
          (el) =>
            el.kind !== "arrow" &&
            el.x + el.width >= minX &&
            el.x <= maxX &&
            el.y + el.height >= minY &&
            el.y <= maxY,
        )
        .map((el) => el.id);
      setSelectedIds(new Set(hits));
    };
    const onUp = () => {
      setMarquee(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Double-click blank canvas -> add sticky note, OR double-click arrow -> edit arrow label
  const handleStageDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest(".canvas-node")) return;
    const world = screenToWorld(e.clientX, e.clientY);
    const itemsMap = new Map(itemsRef.current.map((i) => [i.id, i]));
    const hitArrow = itemsRef.current.find((el) => {
      if (el.kind !== "arrow") return false;
      const geom = getArrowGeometry(el, itemsMap);
      return geom ? distToArrow(world.x, world.y, geom) <= 10 / viewRef.current.zoom : false;
    });
    if (hitArrow) {
      setSelectedIds(new Set([hitArrow.id]));
      setEditingId(hitArrow.id);
      return;
    }
    addElementAt({ kind: "note", x: world.x - 90, y: world.y - 60, width: 180, height: 120, text: "" }, true);
  };

  // Context menu on stage or node
  const openContextMenu = (e: React.MouseEvent, targetId: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    setPopup(null);
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const world = screenToWorld(e.clientX, e.clientY);
    if (targetId && !selectedIds.has(targetId)) {
      setSelectedIds(new Set([targetId]));
    }
    setContextMenu({
      x: Math.min(e.clientX - rect.left, Math.max(8, rect.width - 190)),
      y: Math.min(e.clientY - rect.top, Math.max(8, rect.height - 260)),
      worldX: world.x,
      worldY: world.y,
      targetId,
    });
  };

  // Drag from node anchor port -> live rubber-band connector creation (BoardMix signature UX!)
  const handlePortPointerDown = (e: React.PointerEvent, fromItem: CanvasElement, fromPort: AnchorPort) => {
    if (e.button !== 0) return;
    setPopup(null);
    setContextMenu(null);
    const startPt = getPortPoint(fromItem, fromPort);
    setDraftArrow({
      fromId: fromItem.id,
      fromPort,
      cursorX: startPt.x,
      cursorY: startPt.y,
      targetId: null,
      targetPort: null,
    });

    let latestDraft: DraftArrow = {
      fromId: fromItem.id,
      fromPort,
      cursorX: startPt.x,
      cursorY: startPt.y,
      targetId: null,
      targetPort: null,
    };

    const onMove = (ev: PointerEvent) => {
      const world = screenToWorld(ev.clientX, ev.clientY);
      // Find topmost non-arrow node under pointer (excluding source)
      const candidates = itemsRef.current
        .filter((el) => el.kind !== "arrow" && el.id !== fromItem.id)
        .sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0));
      const pad = 14 / viewRef.current.zoom;
      const hit = candidates.find(
        (el) =>
          world.x >= el.x - pad &&
          world.x <= el.x + el.width + pad &&
          world.y >= el.y - pad &&
          world.y <= el.y + el.height + pad,
      );
      latestDraft = {
        fromId: fromItem.id,
        fromPort,
        cursorX: world.x,
        cursorY: world.y,
        targetId: hit ? hit.id : null,
        targetPort: hit ? getNearestPort(hit, world.x, world.y) : null,
      };
      setDraftArrow(latestDraft);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (latestDraft.targetId && latestDraft.targetPort) {
        const arrow: CanvasElement = {
          id: createElementId(),
          kind: "arrow",
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          text: "",
          color: 0,
          from: latestDraft.fromId,
          to: latestDraft.targetId,
          fromPort: latestDraft.fromPort,
          toPort: latestDraft.targetPort,
          route: "ortho",
          borderHex: "#424242",
          strokeWidth: 2,
          zIndex: nextTopZ(),
        };
        commitItems((prev) => [...prev, arrow]);
        setSelectedIds(new Set([arrow.id]));
      }
      setDraftArrow(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Node pointer down: arrow connect or select & drag with smart guides
  const handleNodePointerDown = (e: React.PointerEvent, item: CanvasElement) => {
    if (e.button === 1 || spaceDown || tool === "hand") return;
    e.stopPropagation();
    setPopup(null);
    setContextMenu(null);

    if (tool === "arrow") {
      if (!arrowStartId) {
        setArrowStartId(item.id);
        flashStatus("已选起点，点击目标元素完成连线");
      } else if (arrowStartId !== item.id) {
        const arrow: CanvasElement = {
          id: createElementId(),
          kind: "arrow",
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          text: "",
          color: 0,
          from: arrowStartId,
          to: item.id,
          route: "ortho",
          borderHex: "#424242",
          strokeWidth: 2,
          zIndex: nextTopZ(),
        };
        commitItems((prev) => [...prev, arrow]);
        setSelectedIds(new Set([arrow.id]));
        setArrowStartId(null);
        setTool("select");
      }
      return;
    }

    if (e.button !== 0) return;

    let nextSelected: Set<string>;
    if (e.shiftKey) {
      nextSelected = new Set(selectedIds);
      if (nextSelected.has(item.id)) nextSelected.delete(item.id);
      else nextSelected.add(item.id);
    } else if (selectedIds.has(item.id)) {
      nextSelected = new Set(selectedIds);
    } else {
      nextSelected = new Set([item.id]);
      if (item.groupId) {
        for (const el of itemsRef.current) {
          if (el.groupId === item.groupId) nextSelected.add(el.id);
        }
      }
    }
    setSelectedIds(nextSelected);

    if (item.locked) return;

    const dragIds = new Set(
      Array.from(nextSelected).filter((id) => {
        const el = itemsRef.current.find((i) => i.id === id);
        return el && el.kind !== "arrow" && !el.locked;
      }),
    );
    if (dragIds.size === 0) return;

    // Container child-following: dragging a container (unless holding Alt) carries contained nodes along
    if (!e.altKey) {
      const draggedContainers = itemsRef.current.filter((el) => dragIds.has(el.id) && el.kind === "container");
      if (draggedContainers.length > 0) {
        for (const candidate of itemsRef.current) {
          if (candidate.kind === "arrow" || candidate.locked || dragIds.has(candidate.id)) continue;
          const cx = candidate.x + candidate.width / 2;
          const cy = candidate.y + candidate.height / 2;
          const inside = draggedContainers.some(
            (c) =>
              c.id !== candidate.id &&
              cx >= c.x &&
              cx <= c.x + c.width &&
              cy >= c.y &&
              cy <= c.y + c.height &&
              (candidate.kind !== "container" || candidate.width * candidate.height < c.width * c.height),
          );
          if (inside) dragIds.add(candidate.id);
        }
      }
    }

    const startWorld = screenToWorld(e.clientX, e.clientY);
    const snapshot = itemsRef.current;
    const origPos = new Map<string, { x: number; y: number }>();
    for (const el of snapshot) {
      if (dragIds.has(el.id)) origPos.set(el.id, { x: el.x, y: el.y });
    }
    const others = snapshot.filter((el) => el.kind !== "arrow" && !dragIds.has(el.id));
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const cur = screenToWorld(ev.clientX, ev.clientY);
      let dx = cur.x - startWorld.x;
      let dy = cur.y - startWorld.y;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;

      const activeGuides: GuideLine[] = [];
      const primaryOrig = origPos.get(item.id);
      if (primaryOrig && others.length > 0) {
        const snapThresh = 6 / viewRef.current.zoom;
        const px = primaryOrig.x + dx;
        const py = primaryOrig.y + dy;
        const pCx = px + item.width / 2;
        const pCy = py + item.height / 2;
        const pR = px + item.width;
        const pB = py + item.height;

        let snappedX = false;
        let snappedY = false;
        for (const o of others) {
          if (!snappedX) {
            const xPairs: [number, number][] = [
              [px, o.x],
              [pCx, o.x + o.width / 2],
              [pR, o.x + o.width],
            ];
            for (const [a, b] of xPairs) {
              if (Math.abs(a - b) <= snapThresh) {
                dx += b - a;
                activeGuides.push({ orientation: "v", pos: b });
                snappedX = true;
                break;
              }
            }
          }
          if (!snappedY) {
            const yPairs: [number, number][] = [
              [py, o.y],
              [pCy, o.y + o.height / 2],
              [pB, o.y + o.height],
            ];
            for (const [a, b] of yPairs) {
              if (Math.abs(a - b) <= snapThresh) {
                dy += b - a;
                activeGuides.push({ orientation: "h", pos: b });
                snappedY = true;
                break;
              }
            }
          }
          if (snappedX && snappedY) break;
        }
      }
      setGuides(activeGuides);

      setItems((prev) => {
        const next = prev.map((el) => {
          const orig = origPos.get(el.id);
          if (!orig) return el;
          return { ...el, x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) };
        });
        itemsRef.current = next;
        return next;
      });
    };

    const onUp = () => {
      setGuides([]);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        pushHistory(snapshot);
        scheduleSave();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // 8-direction resize
  const handleResizePointerDown = (e: React.PointerEvent, item: CanvasElement, dir: ResizeHandleDir) => {
    const startW = screenToWorld(e.clientX, e.clientY);
    const snapshot = itemsRef.current;
    const orig = { x: item.x, y: item.y, w: item.width, h: item.height };
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const cur = screenToWorld(ev.clientX, ev.clientY);
      const dx = cur.x - startW.x;
      const dy = cur.y - startW.y;
      let nx = orig.x;
      let ny = orig.y;
      let nw = orig.w;
      let nh = orig.h;

      if (dir.includes("e")) nw = Math.max(48, orig.w + dx);
      if (dir.includes("s")) nh = Math.max(36, orig.h + dy);
      if (dir.includes("w")) {
        const nextW = Math.max(48, orig.w - dx);
        nx = orig.x + (orig.w - nextW);
        nw = nextW;
      }
      if (dir.includes("n")) {
        const nextH = Math.max(36, orig.h - dy);
        ny = orig.y + (orig.h - nextH);
        nh = nextH;
      }

      moved = true;
      setItems((prev) => {
        const next = prev.map((el) =>
          el.id === item.id ? { ...el, x: Math.round(nx), y: Math.round(ny), width: Math.round(nw), height: Math.round(nh) } : el,
        );
        itemsRef.current = next;
        return next;
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      if (moved) {
        pushHistory(snapshot);
        scheduleSave();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const syncTodoCardOnCanvas = useCallback(
    (todo: TodoItemRecord) => {
      const nextTitle = todo.title;
      const nextStatusLabel = STATUS_LABEL[todo.status];
      const nextPriorityLabel = PRIORITY_LABEL[todo.priority];
      const hasChange = itemsRef.current.some(
        (el) =>
          el.kind === "todo" &&
          el.todoId === todo.id &&
          (el.todoTitle !== nextTitle ||
            el.text !== nextTitle ||
            el.todoStatusLabel !== nextStatusLabel ||
            el.todoPriorityLabel !== nextPriorityLabel),
      );
      if (!hasChange) return;
      commitItems(
        (prev) =>
          prev.map((el) =>
            el.kind === "todo" && el.todoId === todo.id
              ? {
                  ...el,
                  todoTitle: nextTitle,
                  text: nextTitle,
                  todoStatusLabel: nextStatusLabel,
                  todoPriorityLabel: nextPriorityLabel,
                }
              : el,
          ),
        false,
      );
    },
    [commitItems],
  );

  const openTodoDetail = useCallback(
    async (todoId: string) => {
      let list = todos;
      try {
        list = await backend.todoList();
        setTodos(list);
      } catch {
        // Fall back to cached todos
      }
      const found = list.find((t) => t.id === todoId);
      if (!found) {
        flashStatus("该待办已不存在");
        return;
      }
      syncTodoCardOnCanvas(found);
      setViewingTodo(found);
    },
    [flashStatus, syncTodoCardOnCanvas, todos],
  );

  const handleTodoStatusChange = useCallback(
    async (item: TodoItemRecord, status: TodoStatus) => {
      try {
        const updated = await backend.todoUpdate({
          id: item.id,
          title: item.title,
          contentHtml: item.contentHtml,
          contentText: item.contentText,
          priority: item.priority,
          status,
          dueDate: item.dueDate,
          completedAt: status === 2 ? item.completedAt : null,
        });
        setTodos((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        setViewingTodo((prev) => (prev?.id === updated.id ? updated : prev));
        syncTodoCardOnCanvas(updated);
        flashStatus(`状态已更新为「${STATUS_LABEL[updated.status]}」`);
      } catch {
        flashStatus("更新待办状态失败");
      }
    },
    [flashStatus, syncTodoCardOnCanvas],
  );

  const handleTodoSave = useCallback(
    async (data: {
      id?: string;
      title: string;
      contentHtml: string;
      contentText: string;
      priority: TodoPriority;
      status: TodoStatus;
      dueDate: string | null;
      completedAt?: string | null;
    }) => {
      if (!data.id) return;
      const updated = await backend.todoUpdate({
        id: data.id,
        title: data.title,
        contentHtml: data.contentHtml,
        contentText: data.contentText,
        priority: data.priority,
        status: data.status,
        dueDate: data.dueDate,
        completedAt: data.completedAt ?? null,
      });
      setTodos((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setViewingTodo((prev) => (prev?.id === updated.id ? updated : prev));
      syncTodoCardOnCanvas(updated);
      flashStatus("已更新待办");
    },
    [flashStatus, syncTodoCardOnCanvas],
  );

  const handleConfirmDeleteTodo = useCallback(async () => {
    if (!confirmDeleteTodo) return;
    const targetId = confirmDeleteTodo.id;
    try {
      await backend.todoDelete(targetId);
      setTodos((prev) => prev.filter((t) => t.id !== targetId));
      if (viewingTodo?.id === targetId) setViewingTodo(null);
      if (editingTodo?.id === targetId) setEditingTodo(null);
      setConfirmDeleteTodo(null);
      const removedNodeIds = new Set(
        itemsRef.current.filter((el) => el.kind === "todo" && el.todoId === targetId).map((el) => el.id),
      );
      if (removedNodeIds.size > 0) {
        commitItems((prev) =>
          prev.filter((el) => {
            if (removedNodeIds.has(el.id)) return false;
            if (el.kind === "arrow" && ((el.from && removedNodeIds.has(el.from)) || (el.to && removedNodeIds.has(el.to)))) {
              return false;
            }
            return true;
          }),
        );
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of removedNodeIds) next.delete(id);
          return next;
        });
      }
      flashStatus("已删除待办");
    } catch {
      flashStatus("删除待办失败");
    }
  }, [commitItems, confirmDeleteTodo, editingTodo?.id, flashStatus, viewingTodo?.id]);

  const handleNodeDoubleClick = (e: React.MouseEvent, item: CanvasElement) => {
    e.stopPropagation();
    if (item.kind === "todo" && item.todoId) {
      void openTodoDetail(item.todoId);
      return;
    }
    if (item.locked || item.kind === "image" || item.kind === "todo" || item.kind === "arrow") return;
    setEditingId(item.id);
  };

  const commitText = (id: string, text: string) => {
    setEditingId(null);
    const cur = itemsRef.current.find((i) => i.id === id);
    if (!cur || cur.text === text) return;
    commitItems((prev) => prev.map((el) => (el.id === id ? { ...el, text } : el)));
  };

  // Derived rendering data
  const itemsMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const nodes = useMemo(
    () => items.filter((i) => i.kind !== "arrow").sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)),
    [items],
  );
  const arrows = useMemo(() => items.filter((i) => i.kind === "arrow"), [items]);

  const filteredShapes = useMemo(() => {
    const q = shapeSearch.trim().toLowerCase();
    if (!q) return ALL_SHAPES;
    return ALL_SHAPES.filter((s) => `${s.name} ${s.category} ${s.keywords}`.toLowerCase().includes(q));
  }, [shapeSearch]);

  const shapeGroups = useMemo(() => {
    const map = new Map<string, ShapeDef[]>();
    for (const s of filteredShapes) {
      const list = map.get(s.category) ?? [];
      list.push(s);
      map.set(s.category, list);
    }
    return Array.from(map.entries());
  }, [filteredShapes]);

  const containerGroups = useMemo(() => {
    const map = new Map<string, ContainerDef[]>();
    for (const c of CONTAINER_DEFS) {
      const list = map.get(c.category) ?? [];
      list.push(c);
      map.set(c.category, list);
    }
    return Array.from(map.entries());
  }, []);

  const filteredTodos = useMemo(() => {
    return todos.filter((t) => {
      if (todoFilter === "pending") return t.status !== 2;
      if (todoFilter === "done") return t.status === 2;
      return true;
    });
  }, [todos, todoFilter]);

  const todoIdsOnCanvas = useMemo(
    () => new Set(items.filter((i) => i.kind === "todo" && i.todoId).map((i) => i.todoId!)),
    [items],
  );

  const primarySelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const hasArrowSelected = selectedElements.some((e) => e.kind === "arrow");

  // Compute contextual floating style toolbar position right above selected element(s)
  const styleBarPos = useMemo(() => {
    if (selectedElements.length === 0) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    for (const el of selectedElements) {
      if (el.kind === "arrow") {
        const geom = getArrowGeometry(el, itemsMap);
        if (geom) {
          minX = Math.min(minX, geom.mid.x - 40);
          maxX = Math.max(maxX, geom.mid.x + 40);
          minY = Math.min(minY, geom.mid.y - 16);
        }
      } else {
        minX = Math.min(minX, el.x);
        maxX = Math.max(maxX, el.x + el.width);
        minY = Math.min(minY, el.y);
      }
    }
    if (!Number.isFinite(minX)) return null;
    const screenCx = ((minX + maxX) / 2) * view.zoom + view.x;
    const screenTop = minY * view.zoom + view.y;
    const left = Math.max(260, Math.min(stageSize.width - 260, screenCx));
    const top = Math.max(12, Math.min(stageSize.height - 64, screenTop - 52));
    return { left, top };
  }, [itemsMap, selectedElements, stageSize.height, stageSize.width, view.x, view.y, view.zoom]);

  // Minimap geometry
  const minimapData = useMemo(() => {
    const mapW = 168;
    const mapH = 112;
    const pad = 120;
    const vpLeft = -view.x / view.zoom;
    const vpTop = -view.y / view.zoom;
    const vpW = stageSize.width / view.zoom;
    const vpH = stageSize.height / view.zoom;

    let minX = vpLeft;
    let minY = vpTop;
    let maxX = vpLeft + vpW;
    let maxY = vpTop + vpH;
    for (const n of nodes) {
      minX = Math.min(minX, n.x - pad);
      minY = Math.min(minY, n.y - pad);
      maxX = Math.max(maxX, n.x + n.width + pad);
      maxY = Math.max(maxY, n.y + n.height + pad);
    }
    const worldW = Math.max(400, maxX - minX);
    const worldH = Math.max(300, maxY - minY);
    const scale = Math.min((mapW - 12) / worldW, (mapH - 12) / worldH);
    const offX = (mapW - worldW * scale) / 2 - minX * scale;
    const offY = (mapH - worldH * scale) / 2 - minY * scale;

    return {
      mapW,
      mapH,
      scale,
      offX,
      offY,
      vpRect: {
        x: vpLeft * scale + offX,
        y: vpTop * scale + offY,
        w: vpW * scale,
        h: vpH * scale,
      },
    };
  }, [nodes, stageSize.height, stageSize.width, view.x, view.y, view.zoom]);

  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const box = e.currentTarget.getBoundingClientRect();
    const jump = (clientX: number, clientY: number) => {
      const mx = clientX - box.left;
      const my = clientY - box.top;
      const wx = (mx - minimapData.offX) / minimapData.scale;
      const wy = (my - minimapData.offY) / minimapData.scale;
      setView((v) => ({
        ...v,
        x: stageSize.width / 2 - wx * v.zoom,
        y: stageSize.height / 2 - wy * v.zoom,
      }));
    };
    jump(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => jump(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      scheduleSave();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  // Draft live connector geometry
  const draftArrowGeom = useMemo(() => {
    if (!draftArrow) return null;
    const fromEl = itemsMap.get(draftArrow.fromId);
    if (!fromEl) return null;
    const p1 = getPortPoint(fromEl, draftArrow.fromPort);
    const targetEl = draftArrow.targetId ? itemsMap.get(draftArrow.targetId) : undefined;
    const p2 = targetEl && draftArrow.targetPort ? getPortPoint(targetEl, draftArrow.targetPort) : { x: draftArrow.cursorX, y: draftArrow.cursorY };
    const tp: AnchorPort =
      draftArrow.targetPort ??
      (Math.abs(p2.x - p1.x) >= Math.abs(p2.y - p1.y)
        ? p2.x >= p1.x
          ? "left"
          : "right"
        : p2.y >= p1.y
          ? "top"
          : "bottom");
    return buildConnectorGeometry(p1, p2, draftArrow.fromPort, tp, "ortho");
  }, [draftArrow, itemsMap]);

  return (
    <div className="canvas-editor-shell">
      {/* Minimalist Top Bar (BoardMix-inspired, flat square style) */}
      <header className="canvas-toolbar">
        <div className="canvas-toolbar-group">
          <IconButton
            size="sm"
            label="返回画布列表"
            icon={<ArrowLeft size={15} />}
            onClick={async () => {
              await saveNow();
              onBack();
            }}
          />
          <span className="canvas-doc-title" title={doc.title}>
            {doc.title}
          </span>
          <span className={cx("canvas-save-badge", saveState === "error" && "is-error")}>
            {saveState === "saving"
              ? "保存中…"
              : saveState === "dirty"
                ? "未保存"
                : saveState === "error"
                  ? "保存失败"
                  : "已保存"}
          </span>
          {saveState === "error" && (
            <Button size="sm" onClick={() => void saveNow()}>
              重试
            </Button>
          )}
          {statusMsg && <span className="canvas-flash">{statusMsg}</span>}
        </div>

        <div className="canvas-toolbar-group">
          <IconButton size="sm" label="撤销 (Ctrl+Z)" icon={<Undo2 size={14} />} disabled={!historyMeta.canUndo} onClick={undo} />
          <IconButton size="sm" label="重做 (Ctrl+Y)" icon={<Redo2 size={14} />} disabled={!historyMeta.canRedo} onClick={redo} />
          <span className="canvas-sep" />
          <Button size="sm" icon={<FileCode2 size={13} />} onClick={() => setMermaidOpen(true)}>
            Mermaid
          </Button>
          <Button
            size="sm"
            icon={<BookmarkPlus size={13} />}
            disabled={items.length === 0}
            onClick={() => setTemplateDialog({ open: true, name: `${doc.title} 模板`, description: doc.description })}
          >
            存为模板
          </Button>
          <span className="canvas-sep" />
          <IconButton size="sm" label="立即保存 (Ctrl+S)" icon={<Save size={14} />} onClick={() => void saveNow()} />
          <div className="canvas-pop-anchor">
            <Button size="sm" icon={<Download size={13} />} onClick={() => setPopup((p) => (p === "export" ? null : "export"))}>
              导出
            </Button>
            {popup === "export" && (
              <div className="canvas-popover canvas-popover-right">
                <button type="button" className="canvas-pop-item" onClick={() => void handleExportPng()}>
                  <Download size={13} /> 导出 PNG 图片
                </button>
                <button type="button" className="canvas-pop-item" onClick={() => void handleExportHtml()}>
                  <Code2 size={13} /> 导出动态 HTML 网页
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main workspace area */}
      <div className="canvas-editor-body">
        {/* Infinite Stage */}
        <div
          ref={stageRef}
          className={cx(
            "canvas-stage",
            (spaceDown || tool === "hand") && "is-panning",
            tool !== "select" && tool !== "hand" && `tool-${tool}`,
          )}
          onWheel={handleWheel}
          onPointerDown={handleStagePointerDown}
          onDoubleClick={handleStageDoubleClick}
          onContextMenu={(e) => openContextMenu(e, null)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleStageDrop}
        >
          {/* Dot Grid Background */}
          <div
            className="canvas-grid-bg"
            style={{
              backgroundPosition: `${view.x}px ${view.y}px`,
              backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
            }}
          />

          {/* Left Floating Vertical Tool Dock (BoardMix layout) */}
          <aside className="canvas-dock" onPointerDown={(e) => e.stopPropagation()}>
            <IconButton size="sm" label="选择 (V)" active={tool === "select"} icon={<MousePointer2 size={16} />} onClick={() => setTool("select")} />
            <IconButton size="sm" label="抓手平移 (H / 空格)" active={tool === "hand"} icon={<Hand size={16} />} onClick={() => setTool("hand")} />
            <span className="canvas-dock-sep" />
            <IconButton size="sm" label="便签 (N)" active={tool === "note"} icon={<StickyNote size={16} />} onClick={() => setTool("note")} />
            <IconButton size="sm" label="文字 (T)" active={tool === "text"} icon={<Type size={16} />} onClick={() => setTool("text")} />
            <IconButton size="sm" label="矩形 (R)" active={tool === "rect"} icon={<Square size={16} />} onClick={() => setTool("rect")} />
            <IconButton
              size="sm"
              label="连线 (L)"
              active={tool === "arrow"}
              icon={<ArrowRight size={16} />}
              onClick={() => {
                setTool("arrow");
                setArrowStartId(null);
              }}
            />
            <span className="canvas-dock-sep" />
            <IconButton
              size="sm"
              label="图形库（支持拖拽）"
              active={drawer === "shapes"}
              icon={<Shapes size={16} />}
              onClick={() => {
                setPopup(null);
                setDrawer((d) => (d === "shapes" ? null : "shapes"));
              }}
            />
            <div className="canvas-pop-anchor">
              <IconButton
                size="sm"
                label="容器与画板"
                active={popup === "containers"}
                icon={<Box size={16} />}
                onClick={() => {
                  setDrawer(null);
                  setPopup((p) => (p === "containers" ? null : "containers"));
                }}
              />
              {popup === "containers" && (
                <div className="canvas-popover canvas-popover-side canvas-popover-wide">
                  {containerGroups.map(([cat, list]) => (
                    <div key={cat} className="canvas-pop-section">
                      <div className="canvas-pop-title">{cat}</div>
                      <div className="canvas-pop-grid-3">
                        {list.map((c) => (
                          <button key={c.key} type="button" className="canvas-pop-item" onClick={() => addContainer(c)}>
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="canvas-pop-anchor">
              <IconButton
                size="sm"
                label="DDD 领域建模"
                active={popup === "ddd"}
                icon={<Boxes size={16} />}
                onClick={() => {
                  setDrawer(null);
                  setPopup((p) => (p === "ddd" ? null : "ddd"));
                }}
              />
              {popup === "ddd" && (
                <div className="canvas-popover canvas-popover-side canvas-popover-wide">
                  <button type="button" className="canvas-ddd-template-btn" onClick={addCompleteDdd}>
                    <strong>生成完整领域模型</strong>
                    <span>聚合边界 · 聚合根 · 子实体(1:1 / 1:N) · 领域事件 · 处理器</span>
                  </button>
                  <div className="canvas-pop-title" style={{ marginTop: 8 }}>
                    单独添加 DDD 构件
                  </div>
                  <div className="canvas-pop-grid-2">
                    {DDD_DEFS.map((d) => (
                      <button key={d.key} type="button" className="canvas-pop-item" onClick={() => addDddNode(d)}>
                        <span style={{ color: d.accentHex, marginRight: 4 }}>{d.badgeGlyph}</span>
                        {d.shortLabel}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="canvas-pop-item"
                      onClick={() => addContainer(CONTAINER_DEFS.find((c) => c.key === "ddd_aggregate")!)}
                    >
                      聚合边界
                    </button>
                  </div>
                </div>
              )}
            </div>
            <IconButton size="sm" label="插入图片" icon={<ImagePlus size={16} />} onClick={() => void addImage()} />
            <IconButton
              size="sm"
              label="待办抽屉（支持拖拽）"
              active={drawer === "todos"}
              icon={<ListTodo size={16} />}
              onClick={() => {
                setPopup(null);
                setDrawer((d) => (d === "todos" ? null : "todos"));
              }}
            />
          </aside>

          {/* Floating Left Drawer (beside dock): Shapes */}
          {drawer === "shapes" && (
            <aside className="canvas-floating-drawer" onPointerDown={(e) => e.stopPropagation()}>
              <div className="canvas-drawer-head">
                <span>图形库（点击或拖入画布）</span>
                <IconButton size="sm" label="关闭" icon={<X size={14} />} onClick={() => setDrawer(null)} />
              </div>
              <div className="canvas-drawer-search">
                <Input value={shapeSearch} onChange={(e) => setShapeSearch(e.target.value)} placeholder="搜索图形…" />
              </div>
              <div className="canvas-drawer-body">
                {shapeGroups.map(([cat, list]) => (
                  <div key={cat} className="canvas-shape-group">
                    <div className="canvas-shape-group-title">{cat}</div>
                    <div className="canvas-shape-grid">
                      {list.map((shape) => {
                        const { main, extra } = buildShapeSvgPath(shape.key, 36, 26);
                        return (
                          <button
                            key={shape.key}
                            type="button"
                            draggable
                            className="canvas-shape-btn"
                            title={`${shape.name}（点击或拖入画布）`}
                            onDragStart={(e) => {
                              e.dataTransfer.setData("application/x-dedsi-shape", shape.key);
                              e.dataTransfer.effectAllowed = "copy";
                            }}
                            onClick={() => addShapeAt(shape)}
                          >
                            <svg width="36" height="26" viewBox="0 0 36 26">
                              <path
                                d={main}
                                fill={shape.isOpenStroke ? "none" : "#FAFAFA"}
                                stroke="#424242"
                                strokeWidth="1.4"
                              />
                              {extra && <path d={extra} fill="none" stroke="#424242" strokeWidth="1.4" />}
                            </svg>
                            <span>{shape.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          )}

          {/* Floating Left Drawer (beside dock): Todos */}
          {drawer === "todos" && (
            <aside className="canvas-floating-drawer" onPointerDown={(e) => e.stopPropagation()}>
              <div className="canvas-drawer-head">
                <span>待办事项（点击或拖入）</span>
                <div style={{ display: "flex", gap: 4 }}>
                  <IconButton size="sm" label="刷新" icon={<RefreshCw size={13} />} onClick={() => void loadTodos()} />
                  <IconButton size="sm" label="关闭" icon={<X size={14} />} onClick={() => setDrawer(null)} />
                </div>
              </div>
              <div className="canvas-todo-filter">
                {(["pending", "all", "done"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={cx("canvas-todo-filter-btn", todoFilter === k && "is-active")}
                    onClick={() => setTodoFilter(k)}
                  >
                    {k === "pending" ? "未完成" : k === "done" ? "已完成" : "全部"}
                  </button>
                ))}
              </div>
              <div className="canvas-drawer-body">
                {filteredTodos.length === 0 ? (
                  <div className="canvas-drawer-empty">暂无待办</div>
                ) : (
                  filteredTodos.map((t) => {
                    const onCanvas = todoIdsOnCanvas.has(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        draggable
                        className={cx("canvas-drawer-todo", onCanvas && "is-placed")}
                        onDragStart={(e) => {
                          e.dataTransfer.setData("application/x-dedsi-todo", JSON.stringify(t));
                          e.dataTransfer.effectAllowed = "copy";
                        }}
                        onClick={() => addTodoCardAt(t)}
                      >
                        <div className="canvas-drawer-todo-title">{t.title}</div>
                        <div className="canvas-drawer-todo-meta">
                          <span>{STATUS_LABEL[t.status]}</span>
                          <span>{PRIORITY_LABEL[t.priority]}</span>
                          {onCanvas && (
                            <span className="canvas-placed-tag">
                              <Check size={10} /> 已放置
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </aside>
          )}

          {/* World Transform Layer */}
          <div
            className="canvas-world"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            }}
          >
            {/* Connectors SVG Layer */}
            <svg className="canvas-arrows-svg">
              {arrows.map((arrow) => {
                const geom = getArrowGeometry(arrow, itemsMap);
                if (!geom) return null;
                const isSel = selectedIds.has(arrow.id);
                const stroke = isSel ? "#FF6700" : resolveColors(arrow).border;
                const sw = arrow.strokeWidth ?? 2;
                const headLen = 10;
                const mkHead = (tx: number, ty: number, a: number) =>
                  `${tx},${ty} ${tx - headLen * Math.cos(a - Math.PI / 6)},${ty - headLen * Math.sin(a - Math.PI / 6)} ${tx - headLen * Math.cos(a + Math.PI / 6)},${ty - headLen * Math.sin(a + Math.PI / 6)}`;

                return (
                  <g key={arrow.id}>
                    <path
                      d={geom.path}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={sw}
                      strokeLinejoin="miter"
                      strokeDasharray={arrow.dashed || arrow.animated ? "7 5" : undefined}
                      className={arrow.animated ? "canvas-arrow-animated" : undefined}
                    />
                    <polygon points={mkHead(geom.x2, geom.y2, geom.endAngle)} fill={stroke} />
                    {arrow.bidirectional && <polygon points={mkHead(geom.x1, geom.y1, geom.startAngle)} fill={stroke} />}
                  </g>
                );
              })}

              {/* Live drag-to-connect preview arrow */}
              {draftArrowGeom && (
                <g>
                  <path
                    d={draftArrowGeom.path}
                    fill="none"
                    stroke="#FF6700"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                  <circle cx={draftArrowGeom.x2} cy={draftArrowGeom.y2} r={4} fill="#FF6700" />
                </g>
              )}
            </svg>

            {/* Arrow Labels & Inline Label Editor */}
            {arrows.map((arrow) => {
              const geom = getArrowGeometry(arrow, itemsMap);
              if (!geom) return null;
              const isEditing = editingId === arrow.id;
              if (!isEditing && !arrow.text?.trim()) return null;
              return (
                <div
                  key={`lbl_${arrow.id}`}
                  className={cx("canvas-arrow-label", selectedIds.has(arrow.id) && "is-selected")}
                  style={{ left: geom.mid.x, top: geom.mid.y }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedIds(new Set([arrow.id]));
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setEditingId(arrow.id);
                  }}
                >
                  {isEditing ? (
                    <input
                      autoFocus
                      className="canvas-arrow-label-input"
                      defaultValue={arrow.text}
                      placeholder="连线标签…"
                      onBlur={(e) => commitText(arrow.id, e.currentTarget.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitText(arrow.id, e.currentTarget.value);
                        else if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                  ) : (
                    <span>{arrow.text}</span>
                  )}
                </div>
              );
            })}

            {/* Nodes Layer */}
            {nodes.map((item) => (
              <CanvasNodeView
                key={item.id}
                item={item}
                selected={selectedIds.has(item.id)}
                singleSelected={selectedIds.size === 1 && selectedIds.has(item.id)}
                editing={editingId === item.id}
                isArrowTarget={
                  (tool === "arrow" && arrowStartId === item.id) || draftArrow?.targetId === item.id
                }
                onPointerDown={handleNodePointerDown}
                onDoubleClick={handleNodeDoubleClick}
                onContextMenu={(e, it) => openContextMenu(e, it.id)}
                onResizePointerDown={handleResizePointerDown}
                onPortPointerDown={handlePortPointerDown}
                onCommitText={commitText}
                onCancelEdit={() => setEditingId(null)}
              />
            ))}

            {/* Smart Alignment Guides */}
            {guides.map((g, i) =>
              g.orientation === "v" ? (
                <div key={i} className="canvas-guide-v" style={{ left: g.pos }} />
              ) : (
                <div key={i} className="canvas-guide-h" style={{ top: g.pos }} />
              ),
            )}

            {/* Marquee Selection Box */}
            {marquee && (
              <div
                className="canvas-marquee"
                style={{
                  left: Math.min(marquee.x1, marquee.x2),
                  top: Math.min(marquee.y1, marquee.y2),
                  width: Math.abs(marquee.x2 - marquee.x1),
                  height: Math.abs(marquee.y2 - marquee.y1),
                }}
              />
            )}
          </div>

          {/* Contextual Floating Style Bar (floats above selected element(s)) */}
          {selectedElements.length > 0 && styleBarPos && !editingId && (
            <div
              className="canvas-style-bar"
              style={{ left: styleBarPos.left, top: styleBarPos.top }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {!hasArrowSelected && (
                <>
                  <div className="canvas-swatches" title="填充色">
                    {NOTE_COLORS.map((c, idx) => (
                      <button
                        key={c.name}
                        type="button"
                        className="canvas-swatch"
                        style={{ background: c.fill, borderColor: c.border }}
                        title={`填充：${c.name}`}
                        onClick={() => patchSelected({ fillHex: c.fill, borderHex: c.border, color: idx })}
                      />
                    ))}
                  </div>
                  <span className="canvas-sep" />
                  <div className="canvas-swatches" title="边框色">
                    {STROKE_COLORS.slice(0, 6).map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className="canvas-swatch"
                        style={{ background: hex, borderColor: hex }}
                        title={`边框色 ${hex}`}
                        onClick={() => patchSelected({ borderHex: hex })}
                      />
                    ))}
                  </div>
                  <span className="canvas-sep" />
                  <IconButton
                    size="sm"
                    label="减小字号"
                    icon={<Minus size={12} />}
                    onClick={() =>
                      patchSelected({ fontSize: Math.max(10, (primarySelected?.fontSize ?? 13) - 2) })
                    }
                  />
                  <span className="canvas-font-size">{primarySelected?.fontSize ?? 13}</span>
                  <IconButton
                    size="sm"
                    label="增大字号"
                    icon={<Plus size={12} />}
                    onClick={() =>
                      patchSelected({ fontSize: Math.min(48, (primarySelected?.fontSize ?? 13) + 2) })
                    }
                  />
                  <IconButton
                    size="sm"
                    label="加粗"
                    active={Boolean(primarySelected?.bold)}
                    icon={<Bold size={13} />}
                    onClick={() => patchSelected({ bold: !primarySelected?.bold })}
                  />
                  <IconButton size="sm" label="左对齐" icon={<AlignLeft size={13} />} onClick={() => patchSelected({ textAlign: "left" })} />
                  <IconButton size="sm" label="居中" icon={<AlignCenter size={13} />} onClick={() => patchSelected({ textAlign: "center" })} />
                  <IconButton size="sm" label="右对齐" icon={<AlignRight size={13} />} onClick={() => patchSelected({ textAlign: "right" })} />
                  <span className="canvas-sep" />
                  <IconButton size="sm" label="置于顶层" icon={<BringToFront size={13} />} onClick={() => patchSelected({ zIndex: nextTopZ() })} />
                  <IconButton size="sm" label="置于底层" icon={<SendToBack size={13} />} onClick={() => patchSelected({ zIndex: nextBottomZ() })} />
                  {selectedNodes.length >= 2 && (
                    <>
                      <span className="canvas-sep" />
                      <IconButton size="sm" label="左对齐" icon={<AlignHorizontalJustifyStart size={13} />} onClick={() => alignSelected("left")} />
                      <IconButton size="sm" label="水平居中" icon={<AlignHorizontalJustifyCenter size={13} />} onClick={() => alignSelected("centerX")} />
                      <IconButton size="sm" label="右对齐" icon={<AlignHorizontalJustifyEnd size={13} />} onClick={() => alignSelected("right")} />
                      <IconButton size="sm" label="顶对齐" icon={<AlignVerticalJustifyStart size={13} />} onClick={() => alignSelected("top")} />
                      <IconButton size="sm" label="垂直居中" icon={<AlignVerticalJustifyCenter size={13} />} onClick={() => alignSelected("centerY")} />
                      <IconButton size="sm" label="底对齐" icon={<AlignVerticalJustifyEnd size={13} />} onClick={() => alignSelected("bottom")} />
                      <div className="canvas-pop-anchor">
                        <Button size="sm" onClick={() => setPopup((p) => (p === "spacing" ? null : "spacing"))}>
                          间距
                        </Button>
                        {popup === "spacing" && (
                          <div className="canvas-popover">
                            <div className="canvas-pop-title">固定间距 (px)</div>
                            <div className="canvas-spacing-row">
                              <Input type="number" value={spacingGap} onChange={(e) => setSpacingGap(e.target.value)} />
                              <Button size="sm" onClick={() => applySpacing("h", false)}>
                                水平
                              </Button>
                              <Button size="sm" onClick={() => applySpacing("v", false)}>
                                垂直
                              </Button>
                            </div>
                            {selectedNodes.length >= 3 && (
                              <>
                                <div className="canvas-pop-title" style={{ marginTop: 8 }}>
                                  均匀分布
                                </div>
                                <div className="canvas-spacing-row">
                                  <Button size="sm" icon={<AlignHorizontalDistributeCenter size={13} />} onClick={() => applySpacing("h", true)}>
                                    水平均分
                                  </Button>
                                  <Button size="sm" icon={<AlignVerticalDistributeCenter size={13} />} onClick={() => applySpacing("v", true)}>
                                    垂直均分
                                  </Button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                      <IconButton
                        size="sm"
                        label="组合 / 取消组合"
                        icon={
                          selectedNodes.every((n) => n.groupId && n.groupId === selectedNodes[0].groupId) ? (
                            <Ungroup size={13} />
                          ) : (
                            <Group size={13} />
                          )
                        }
                        onClick={toggleGroupSelected}
                      />
                    </>
                  )}
                  <IconButton
                    size="sm"
                    label="复制副本 (Ctrl+D)"
                    icon={<Copy size={13} />}
                    onClick={duplicateSelected}
                  />
                  <IconButton
                    size="sm"
                    label={primarySelected?.locked ? "解锁" : "锁定"}
                    active={Boolean(primarySelected?.locked)}
                    icon={primarySelected?.locked ? <Lock size={13} /> : <Unlock size={13} />}
                    onClick={() => patchSelected({ locked: !primarySelected?.locked })}
                  />
                </>
              )}

              {hasArrowSelected && (
                <>
                  <div className="canvas-swatches">
                    {STROKE_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className="canvas-swatch"
                        style={{ background: hex, borderColor: hex }}
                        onClick={() => patchSelected({ borderHex: hex })}
                      />
                    ))}
                  </div>
                  <span className="canvas-sep" />
                  {(["ortho", "straight", "curved"] as ArrowRoute[]).map((rt) => (
                    <Button
                      key={rt}
                      size="sm"
                      variant={(primarySelected?.route ?? "ortho") === rt ? "primary" : "default"}
                      onClick={() => patchSelected({ route: rt })}
                    >
                      {rt === "ortho" ? "折线" : rt === "straight" ? "直线" : "曲线"}
                    </Button>
                  ))}
                  <span className="canvas-sep" />
                  <Button size="sm" onClick={() => patchSelected({ dashed: !primarySelected?.dashed })}>
                    {primarySelected?.dashed ? "实线" : "虚线"}
                  </Button>
                  <Button size="sm" onClick={() => patchSelected({ bidirectional: !primarySelected?.bidirectional })}>
                    {primarySelected?.bidirectional ? "单向" : "双向"}
                  </Button>
                  <Button size="sm" onClick={() => patchSelected({ animated: !primarySelected?.animated })}>
                    {primarySelected?.animated ? "停止流动" : "流动"}
                  </Button>
                  {primarySelected && (
                    <Button size="sm" onClick={() => setEditingId(primarySelected.id)}>
                      标签
                    </Button>
                  )}
                </>
              )}

              <span className="canvas-sep" />
              <IconButton size="sm" label="删除 (Delete)" icon={<Trash2 size={13} />} onClick={deleteSelected} />
            </div>
          )}

          {/* Right-click Context Menu */}
          {contextMenu && (
            <div
              className="canvas-context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              {contextMenu.targetId ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(contextMenu.targetId);
                      setContextMenu(null);
                    }}
                  >
                    <span>编辑文字</span>
                    <kbd>F2</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      copySelected();
                      setContextMenu(null);
                    }}
                  >
                    <span>复制</span>
                    <kbd>Ctrl+C</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      duplicateSelected();
                      setContextMenu(null);
                    }}
                  >
                    <span>创建副本</span>
                    <kbd>Ctrl+D</kbd>
                  </button>
                  <div className="canvas-ctx-sep" />
                  <button
                    type="button"
                    onClick={() => {
                      patchSelected({ zIndex: nextTopZ() });
                      setContextMenu(null);
                    }}
                  >
                    <span>置于顶层</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      patchSelected({ zIndex: nextBottomZ() });
                      setContextMenu(null);
                    }}
                  >
                    <span>置于底层</span>
                  </button>
                  {selectedNodes.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        toggleGroupSelected();
                        setContextMenu(null);
                      }}
                    >
                      <span>组合 / 取消组合</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      patchSelected({ locked: !primarySelected?.locked });
                      setContextMenu(null);
                    }}
                  >
                    <span>{primarySelected?.locked ? "解锁" : "锁定"}</span>
                  </button>
                  <div className="canvas-ctx-sep" />
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => {
                      deleteSelected();
                      setContextMenu(null);
                    }}
                  >
                    <span>删除</span>
                    <kbd>Del</kbd>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={clipboardRef.current.length === 0}
                    onClick={() => {
                      pasteClipboard();
                      setContextMenu(null);
                    }}
                  >
                    <span>粘贴</span>
                    <kbd>Ctrl+V</kbd>
                  </button>
                  <div className="canvas-ctx-sep" />
                  <button
                    type="button"
                    onClick={() => {
                      addElementAt({
                        kind: "note",
                        x: contextMenu.worldX - 90,
                        y: contextMenu.worldY - 60,
                        width: 180,
                        height: 120,
                        text: "",
                      }, true);
                      setContextMenu(null);
                    }}
                  >
                    <span>在此添加便签</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addElementAt({
                        kind: "text",
                        x: contextMenu.worldX - 80,
                        y: contextMenu.worldY - 20,
                        width: 180,
                        height: 44,
                        text: "",
                      }, true);
                      setContextMenu(null);
                    }}
                  >
                    <span>在此添加文字</span>
                  </button>
                  <div className="canvas-ctx-sep" />
                  <button
                    type="button"
                    onClick={() => {
                      fitToView();
                      setContextMenu(null);
                    }}
                  >
                    <span>适应窗口</span>
                    <kbd>F</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setView({ x: 0, y: 0, zoom: 1 });
                      scheduleSave();
                      setContextMenu(null);
                    }}
                  >
                    <span>重置视图 (100%)</span>
                  </button>
                </>
              )}
            </div>
          )}

          {/* Bottom-Right Minimap & Zoom Controls */}
          <div className="canvas-bottom-right" onPointerDown={(e) => e.stopPropagation()}>
            {showMinimap && (
              <div
                className="canvas-minimap"
                style={{ width: minimapData.mapW, height: minimapData.mapH }}
                onPointerDown={handleMinimapPointerDown}
                title="点击或拖动小地图平移画布"
              >
                <svg width={minimapData.mapW} height={minimapData.mapH}>
                  {nodes.map((n) => (
                    <rect
                      key={n.id}
                      x={n.x * minimapData.scale + minimapData.offX}
                      y={n.y * minimapData.scale + minimapData.offY}
                      width={Math.max(3, n.width * minimapData.scale)}
                      height={Math.max(2, n.height * minimapData.scale)}
                      fill={selectedIds.has(n.id) ? "#FF6700" : "#B0B0B0"}
                      opacity={n.kind === "container" ? 0.35 : 0.85}
                    />
                  ))}
                  <rect
                    x={minimapData.vpRect.x}
                    y={minimapData.vpRect.y}
                    width={minimapData.vpRect.w}
                    height={minimapData.vpRect.h}
                    fill="rgba(255, 103, 0, 0.08)"
                    stroke="#FF6700"
                    strokeWidth={1.2}
                  />
                </svg>
              </div>
            )}

            <div className="canvas-zoom-bar">
              <IconButton
                size="sm"
                label="缩小"
                icon={<Minus size={13} />}
                onClick={() => {
                  setView((v) => ({ ...v, zoom: Math.max(0.15, Number((v.zoom - 0.15).toFixed(2))) }));
                  scheduleSave();
                }}
              />
              <button
                type="button"
                className="canvas-zoom-pct"
                title="重置为 100%"
                onClick={() => {
                  setView((v) => ({ ...v, zoom: 1 }));
                  scheduleSave();
                }}
              >
                {Math.round(view.zoom * 100)}%
              </button>
              <IconButton
                size="sm"
                label="放大"
                icon={<Plus size={13} />}
                onClick={() => {
                  setView((v) => ({ ...v, zoom: Math.min(3.5, Number((v.zoom + 0.15).toFixed(2))) }));
                  scheduleSave();
                }}
              />
              <span className="canvas-sep" />
              <IconButton size="sm" label="适应窗口 (F)" icon={<Maximize2 size={13} />} onClick={fitToView} />
              <IconButton
                size="sm"
                label={showMinimap ? "隐藏小地图" : "显示小地图"}
                active={showMinimap}
                icon={<MapIcon size={13} />}
                onClick={() => setShowMinimap((s) => !s)}
              />
            </div>
          </div>

          {loaded && items.length === 0 && (
            <div className="canvas-hint-overlay">
              <Layers size={18} />
              <span>双击空白处添加便签 · 悬停元素四周锚点拖拽连线 · 图形/待办可直接拖入画布</span>
            </div>
          )}
        </div>
      </div>

      {viewingTodo && (
        <TodoDetailDialog
          item={viewingTodo}
          onClose={() => setViewingTodo(null)}
          onEdit={(item) => setEditingTodo(item)}
          onDelete={(item) => setConfirmDeleteTodo(item)}
          onStatusChange={(item, status) => void handleTodoStatusChange(item, status)}
        />
      )}

      {editingTodo && (
        <TodoEditorDialog
          item={editingTodo}
          onClose={() => setEditingTodo(null)}
          onSave={handleTodoSave}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteTodo)}
        title="删除待办"
        confirmLabel="删除"
        onCancel={() => setConfirmDeleteTodo(null)}
        onConfirm={() => void handleConfirmDeleteTodo()}
      >
        确定删除待办「{confirmDeleteTodo?.title}」吗？同时会从当前画布移除对应待办卡片，此操作不可撤销。
      </ConfirmDialog>

      {mermaidOpen && (
        <MermaidDialog
          items={items}
          selectedIds={selectedIds}
          onClose={() => setMermaidOpen(false)}
          onImport={(src) => {
            const center = viewportCenterWorld();
            const generated = parseMermaidToCanvas(src, center.x, center.y - 120, nextTopZ(), nextBottomZ());
            if (generated.length === 0) {
              flashStatus("未识别到可生成的 Mermaid 节点");
              return;
            }
            commitItems((prev) => [...prev, ...generated]);
            setSelectedIds(new Set(generated.map((g) => g.id)));
            flashStatus(`已生成 ${generated.filter((g) => g.kind !== "arrow").length} 个节点`);
          }}
        />
      )}

      <Dialog
        open={templateDialog.open}
        onClose={() => setTemplateDialog((s) => ({ ...s, open: false }))}
        title="存为自定义画布模板"
        width={420}
        footer={
          <>
            <Button onClick={() => setTemplateDialog((s) => ({ ...s, open: false }))}>取消</Button>
            <Button
              variant="primary"
              disabled={!templateDialog.name.trim()}
              onClick={async () => {
                try {
                  await backend.canvasSaveTemplate(
                    templateDialog.name.trim(),
                    templateDialog.description.trim(),
                    itemsRef.current,
                  );
                  setTemplateDialog((s) => ({ ...s, open: false }));
                  flashStatus("已存为自定义模板");
                } catch (e) {
                  flashStatus(`保存模板失败：${e instanceof Error ? e.message : String(e)}`);
                }
              }}
            >
              保存模板
            </Button>
          </>
        }
      >
        <div className="todo-form">
          <label className="todo-field">
            <span className="todo-field-label">模板名称</span>
            <Input
              autoFocus
              value={templateDialog.name}
              onChange={(e) => setTemplateDialog((s) => ({ ...s, name: e.target.value }))}
              placeholder="例如：电商微服务架构模板"
            />
          </label>
          <label className="todo-field">
            <span className="todo-field-label">模板说明（可选）</span>
            <Textarea
              rows={3}
              value={templateDialog.description}
              onChange={(e) => setTemplateDialog((s) => ({ ...s, description: e.target.value }))}
              placeholder="简述该模板的适用场景…"
            />
          </label>
        </div>
      </Dialog>
    </div>
  );
}
