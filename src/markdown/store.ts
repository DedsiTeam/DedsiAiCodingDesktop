import { create } from "zustand";

export type MarkdownViewMode = "split" | "edit" | "preview";

const STORAGE_KEY = "dedsi:markdown:v1";

interface PersistedMarkdownState {
  content: string;
  savedContent: string;
  fileName: string;
  filePath: string | null;
  splitRatio: number;
  viewMode: MarkdownViewMode;
  syncScroll: boolean;
}

const DEFAULT_STATE: PersistedMarkdownState = {
  content: "",
  savedContent: "",
  fileName: "未命名.md",
  filePath: null,
  splitRatio: 0.5,
  viewMode: "split",
  syncScroll: true,
};

function loadPersisted(): PersistedMarkdownState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedMarkdownState>;
    const splitRatio =
      typeof parsed.splitRatio === "number" && Number.isFinite(parsed.splitRatio)
        ? Math.min(0.8, Math.max(0.2, parsed.splitRatio))
        : DEFAULT_STATE.splitRatio;
    const viewMode: MarkdownViewMode =
      parsed.viewMode === "split" || parsed.viewMode === "edit" || parsed.viewMode === "preview"
        ? parsed.viewMode
        : DEFAULT_STATE.viewMode;
    return {
      content: typeof parsed.content === "string" ? parsed.content : DEFAULT_STATE.content,
      savedContent: typeof parsed.savedContent === "string" ? parsed.savedContent : DEFAULT_STATE.savedContent,
      fileName: typeof parsed.fileName === "string" && parsed.fileName.trim() ? parsed.fileName : DEFAULT_STATE.fileName,
      filePath: typeof parsed.filePath === "string" && parsed.filePath.trim() ? parsed.filePath : null,
      splitRatio,
      viewMode,
      syncScroll: typeof parsed.syncScroll === "boolean" ? parsed.syncScroll : DEFAULT_STATE.syncScroll,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

let persistTimer: number | null = null;
function schedulePersist(state: PersistedMarkdownState) {
  if (persistTimer !== null) window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors for very large files.
    }
  }, 200);
}

interface MarkdownStore extends PersistedMarkdownState {
  setContent: (content: string) => void;
  newDocument: () => void;
  loadDocument: (doc: { content: string; fileName: string; filePath: string | null }) => void;
  markSaved: (filePath: string, fileName: string, content: string) => void;
  setSplitRatio: (ratio: number) => void;
  setViewMode: (mode: MarkdownViewMode) => void;
  toggleSyncScroll: () => void;
}

const initial = loadPersisted();

function pickPersisted(s: MarkdownStore): PersistedMarkdownState {
  return {
    content: s.content,
    savedContent: s.savedContent,
    fileName: s.fileName,
    filePath: s.filePath,
    splitRatio: s.splitRatio,
    viewMode: s.viewMode,
    syncScroll: s.syncScroll,
  };
}

export const useMarkdownStore = create<MarkdownStore>((set, get) => ({
  ...initial,

  setContent: (content) => {
    set({ content });
    schedulePersist(pickPersisted(get()));
  },

  newDocument: () => {
    set({
      content: "",
      savedContent: "",
      fileName: "未命名.md",
      filePath: null,
    });
    schedulePersist(pickPersisted(get()));
  },

  loadDocument: ({ content, fileName, filePath }) => {
    set({
      content,
      savedContent: content,
      fileName: fileName.trim() || "未命名.md",
      filePath,
    });
    schedulePersist(pickPersisted(get()));
  },

  markSaved: (filePath, fileName, content) => {
    set({
      filePath,
      fileName: fileName.trim() || "未命名.md",
      savedContent: content,
    });
    schedulePersist(pickPersisted(get()));
  },

  setSplitRatio: (ratio) => {
    const clamped = Math.min(0.8, Math.max(0.2, ratio));
    set({ splitRatio: clamped });
    schedulePersist(pickPersisted(get()));
  },

  setViewMode: (viewMode) => {
    set({ viewMode });
    schedulePersist(pickPersisted(get()));
  },

  toggleSyncScroll: () => {
    set((s) => ({ syncScroll: !s.syncScroll }));
    schedulePersist(pickPersisted(get()));
  },
}));
