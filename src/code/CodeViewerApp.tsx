import { dragCodePath } from "../fileDrop";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  FoldVertical,
  Home,
  Link2,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { backend, type CodeFileContent, type CodeSymbolLocation, type CodeTreeEntry } from "../backend";
import { Button, IconButton, Indicator, ResizeHandle, cx } from "../ui";
import { highlightCodeLines } from "./highlight";
import "./CodeViewer.css";

interface OpenTab {
  path: string;
  name: string;
  loading: boolean;
  file?: CodeFileContent;
  error?: string;
}

interface NavPoint {
  path: string;
  line: number;
}

const EXT_COLOR: Record<string, string> = {
  cs: "#68217a",
  ts: "#2563eb",
  tsx: "#2563eb",
  js: "#d97706",
  jsx: "#d97706",
  mjs: "#d97706",
  java: "#c2410c",
  rs: "#b45309",
  json: "#0d9488",
  css: "#7c3aed",
  scss: "#7c3aed",
  html: "#e11d48",
  md: "#4b5563",
};

const KIND_LABEL: Record<string, string> = {
  method: "方法",
  function: "函数",
  class: "类",
  interface: "接口",
  type: "类型",
  property: "属性",
};

const baseName = (path: string) => path.split("/").pop() || path;

const toAbsolutePath = (root: string, relPath: string) => {
  const cleanRel = relPath.replace(/^[\\/]+/, "");
  if (!cleanRel) return root;
  const isWin = root.includes("\\") && !root.startsWith("/");
  if (isWin) {
    const cleanRoot = root.replace(/[\\/]+$/, "");
    return `${cleanRoot}\\${cleanRel.replace(/\//g, "\\")}`;
  }
  const cleanRoot = root === "/" ? "" : root.replace(/\/+$/, "");
  return `${cleanRoot}/${cleanRel}`;
};

export function CodeViewerApp({ cwd, title }: { cwd: string; title: string }) {
  const [sidebarWidth, setSidebarWidth] = useState(268);
  const [childrenMap, setChildrenMap] = useState<Record<string, CodeTreeEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([""]));
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeFilter, setTreeFilter] = useState("");
  const [filteredFiles, setFilteredFiles] = useState<string[] | null>(null);

  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [highlightLine, setHighlightLine] = useState<{ path: string; line: number; seq: number } | null>(null);
  const [statusHint, setStatusHint] = useState<string | null>(null);

  // Back / Forward history
  const [history, setHistory] = useState<NavPoint[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // Definition picker popover when multiple definitions match
  const [defPicker, setDefPicker] = useState<{
    symbol: string;
    x: number;
    y: number;
    items: CodeSymbolLocation[];
  } | null>(null);

  // Tree context menu for copying relative / absolute path
  const [treeMenu, setTreeMenu] = useState<{
    relPath: string;
    x: number;
    y: number;
  } | null>(null);

  // Quick-open modal (Cmd/Ctrl + P)
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState("");
  const [quickResults, setQuickResults] = useState<string[]>([]);
  const [quickActive, setQuickActive] = useState(0);

  const codeScrollRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const childrenMapRef = useRef(childrenMap);
  childrenMapRef.current = childrenMap;
  const hintTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const jumpSeqRef = useRef(0);

  const flashHint = useCallback((msg: string) => {
    setStatusHint(msg);
    clearTimeout(hintTimerRef.current);
    hintTimerRef.current = setTimeout(() => setStatusHint(null), 2600);
  }, []);

  useEffect(() => () => clearTimeout(hintTimerRef.current), []);

  const loadDir = useCallback(
    async (rel: string) => {
      setLoadingDirs((prev) => new Set(prev).add(rel));
      if (rel === "") setTreeError(null);
      try {
        const list = await backend.codeListDir(cwd, rel);
        setChildrenMap((prev) => ({ ...prev, [rel]: list }));
      } catch (err) {
        if (rel === "") setTreeError(String(err));
        else flashHint(`读取目录失败：${String(err)}`);
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(rel);
          return next;
        });
      }
    },
    [cwd, flashHint],
  );

  useEffect(() => {
    void loadDir("");
  }, [loadDir]);

  // Sidebar quick filter via project file search
  useEffect(() => {
    const q = treeFilter.trim();
    if (!q) {
      setFilteredFiles(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void backend
        .listProjectFiles(cwd, q)
        .then((list) => {
          if (!cancelled) setFilteredFiles(list);
        })
        .catch(() => {
          if (!cancelled) setFilteredFiles([]);
        });
    }, 100);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cwd, treeFilter]);

  // Quick-open Cmd/Ctrl+P search
  useEffect(() => {
    if (!quickOpen) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void backend
        .listProjectFiles(cwd, quickQuery.trim())
        .then((list) => {
          if (!cancelled) {
            setQuickResults(list);
            setQuickActive(0);
          }
        })
        .catch(() => {
          if (!cancelled) setQuickResults([]);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cwd, quickOpen, quickQuery]);

  const scrollToLine = useCallback((path: string, line: number) => {
    const seq = ++jumpSeqRef.current;
    setHighlightLine({ path, line, seq });
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const container = codeScrollRef.current;
        if (!container) return;
        const row = container.querySelector<HTMLElement>(`[data-line="${line}"]`);
        row?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    });
  }, []);

  const pushNav = useCallback(
    (point: NavPoint) => {
      setHistory((prev) => {
        const trimmed = prev.slice(0, historyIndex + 1);
        const last = trimmed[trimmed.length - 1];
        if (last && last.path === point.path && last.line === point.line) return trimmed;
        const next = [...trimmed, point].slice(-80);
        setHistoryIndex(next.length - 1);
        return next;
      });
    },
    [historyIndex],
  );

  const revealInTree = useCallback(
    async (relPath: string) => {
      const parts = relPath.split("/");
      const ancestors: string[] = [""];
      for (let i = 0; i < parts.length - 1; i++) {
        ancestors.push(parts.slice(0, i + 1).join("/"));
      }
      const missing = ancestors.filter((dir) => !childrenMapRef.current[dir]);
      if (missing.length > 0) {
        await Promise.all(
          missing.map(async (dir) => {
            try {
              const list = await backend.codeListDir(cwd, dir);
              setChildrenMap((prev) => ({ ...prev, [dir]: list }));
            } catch {
              /* ignore individual directory load failures */
            }
          }),
        );
      }
      setTreeFilter("");
      setFilteredFiles(null);
      setExpanded((prev) => {
        const next = new Set(prev);
        for (const dir of ancestors) next.add(dir);
        return next;
      });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const el = treeRef.current?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(relPath)}"]`);
          el?.scrollIntoView({ block: "center", behavior: "smooth" });
        });
      });
    },
    [cwd],
  );

  const openFile = useCallback(
    async (relPath: string, targetLine?: number, recordHistory = true) => {
      setDefPicker(null);
      setActivePath(relPath);
      void revealInTree(relPath);

      const alreadyOpen = tabs.find((t) => t.path === relPath);
      if (recordHistory) {
        pushNav({ path: relPath, line: targetLine ?? 1 });
      }

      if (alreadyOpen && (alreadyOpen.file || alreadyOpen.loading)) {
        if (targetLine) scrollToLine(relPath, targetLine);
        return;
      }

      setTabs((prev) => {
        if (prev.some((t) => t.path === relPath)) {
          return prev.map((t) => (t.path === relPath ? { ...t, loading: true, error: undefined } : t));
        }
        return [...prev, { path: relPath, name: baseName(relPath), loading: true }];
      });

      try {
        const file = await backend.codeReadFile(cwd, relPath);
        setTabs((prev) => prev.map((t) => (t.path === relPath ? { ...t, loading: false, file, error: undefined } : t)));
        if (targetLine) scrollToLine(relPath, targetLine);
      } catch (err) {
        setTabs((prev) =>
          prev.map((t) => (t.path === relPath ? { ...t, loading: false, error: String(err) } : t)),
        );
      }
    },
    [cwd, pushNav, revealInTree, scrollToLine, tabs],
  );

  const closeTab = useCallback(
    (relPath: string) => {
      setTabs((prev) => {
        const idx = prev.findIndex((t) => t.path === relPath);
        if (idx < 0) return prev;
        const next = prev.filter((t) => t.path !== relPath);
        if (activePath === relPath) {
          const fallback = next[Math.min(idx, next.length - 1)]?.path ?? null;
          setActivePath(fallback);
        }
        return next;
      });
    },
    [activePath],
  );

  const goBack = useCallback(() => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    setHistoryIndex(nextIdx);
    const point = history[nextIdx];
    if (point) void openFile(point.path, point.line, false);
  }, [history, historyIndex, openFile]);

  const goForward = useCallback(() => {
    if (historyIndex < 0 || historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    setHistoryIndex(nextIdx);
    const point = history[nextIdx];
    if (point) void openFile(point.path, point.line, false);
  }, [history, historyIndex, openFile]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setQuickOpen(true);
        setQuickQuery("");
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        goForward();
        return;
      }
      if (e.key === "Escape") {
        if (treeMenu) setTreeMenu(null);
        else if (defPicker) setDefPicker(null);
        else if (quickOpen) setQuickOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [defPicker, goBack, goForward, quickOpen, treeMenu]);

  // Close tree context menu on outside click / blur / scroll
  useEffect(() => {
    if (!treeMenu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".code-context-menu")) setTreeMenu(null);
    };
    const onClose = () => setTreeMenu(null);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("blur", onClose);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("blur", onClose);
      window.removeEventListener("resize", onClose);
    };
  }, [treeMenu]);

  const openTreeMenu = useCallback((e: ReactMouseEvent<HTMLElement>, relPath: string) => {
    e.preventDefault();
    e.stopPropagation();
    const menuWidth = 188;
    const menuHeight = 84;
    const x = Math.max(8, Math.min(e.clientX, window.innerWidth - menuWidth - 8));
    const y = Math.max(8, Math.min(e.clientY, window.innerHeight - menuHeight - 8));
    setTreeMenu({ relPath, x, y });
  }, []);

  const copyTreePath = useCallback(
    async (kind: "relative" | "absolute") => {
      if (!treeMenu) return;
      const text = kind === "relative" ? treeMenu.relPath : toAbsolutePath(cwd, treeMenu.relPath);
      setTreeMenu(null);
      try {
        await navigator.clipboard.writeText(text);
        flashHint(kind === "relative" ? "已复制项目内路径" : "已复制绝对路径");
      } catch (err) {
        flashHint(`复制失败：${String(err)}`);
      }
    },
    [cwd, flashHint, treeMenu],
  );

  // Close definition picker on outside click
  useEffect(() => {
    if (!defPicker) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest(".code-def-picker")) setDefPicker(null);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [defPicker]);

  const toggleDir = (relPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(relPath)) {
        next.delete(relPath);
      } else {
        next.add(relPath);
        if (!childrenMap[relPath]) void loadDir(relPath);
      }
      return next;
    });
  };

  const collapseAll = () => {
    setExpanded(new Set([""]));
  };

  const activeTab = useMemo(() => tabs.find((t) => t.path === activePath) ?? null, [tabs, activePath]);

  const highlighted = useMemo(() => {
    if (!activeTab?.file || activeTab.file.binary) return null;
    return highlightCodeLines(activeTab.file.content, activeTab.path);
  }, [activeTab?.file, activeTab?.path]);

  const handleCodeClick = async (e: ReactMouseEvent<HTMLDivElement>) => {
    const symEl = (e.target as HTMLElement).closest<HTMLElement>("[data-symbol]");
    if (!symEl || !activePath) return;
    const symbol = symEl.dataset.symbol;
    if (!symbol) return;

    const lineEl = symEl.closest<HTMLElement>("[data-line]");
    const fromLine = lineEl ? Number(lineEl.dataset.line) || 1 : 1;

    try {
      const defs = await backend.codeFindDefinitions(cwd, activePath, symbol);
      if (defs.length === 0) {
        flashHint(`未找到 "${symbol}" 的定义`);
        return;
      }
      // Filter out the exact line the user just clicked on if other definitions exist
      const others = defs.filter((d) => !(d.path === activePath && d.line === fromLine));
      const candidates = others.length > 0 ? others : defs;

      if (candidates.length === 1) {
        const dest = candidates[0];
        if (dest.path === activePath && dest.line === fromLine) {
          flashHint(`当前行即 "${symbol}" 的定义`);
          return;
        }
        pushNav({ path: activePath, line: fromLine });
        void openFile(dest.path, dest.line, true);
        return;
      }

      const x = Math.min(e.clientX, window.innerWidth - 460);
      const y = Math.min(e.clientY + 14, window.innerHeight - 280);
      pushNav({ path: activePath, line: fromLine });
      setDefPicker({ symbol, x: Math.max(12, x), y: Math.max(56, y), items: candidates });
    } catch (err) {
      flashHint(`跳转失败：${String(err)}`);
    }
  };

  const renderTree = (parentRel: string, depth: number) => {
    const entries = childrenMap[parentRel] ?? [];
    return entries.map((entry) => {
      const isOpen = expanded.has(entry.path);
      const isActive = !entry.isDir && activePath === entry.path;
      const isLoading = loadingDirs.has(entry.path);
      return (
        <div key={entry.path}>
          <button
            type="button"
            data-tree-path={entry.path}
            onPointerDown={(e) => dragCodePath(e, `${cwd}/${entry.path}`)}
            onContextMenu={(e) => openTreeMenu(e, entry.path)}
            className={cx("code-tree-row", isActive && "is-active", treeMenu?.relPath === entry.path && "is-context")}
            style={{ paddingLeft: 10 + depth * 14 }}
            title={entry.path}
            onClick={() => {
              if (entry.isDir) toggleDir(entry.path);
              else void openFile(entry.path);
            }}
          >
            <span className="code-tree-arrow">
              {entry.isDir ? (
                isLoading ? (
                  <Indicator variant="loading" />
                ) : isOpen ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )
              ) : null}
            </span>
            {entry.isDir ? (
              isOpen ? (
                <FolderOpen size={14} className="code-tree-folder" />
              ) : (
                <Folder size={14} className="code-tree-folder" />
              )
            ) : (
              <FileCode2
                size={14}
                className="code-tree-file"
                style={{ color: EXT_COLOR[entry.ext] ?? "var(--g500)" }}
              />
            )}
            <span className="code-tree-name">{entry.name}</span>
          </button>
          {entry.isDir && isOpen && renderTree(entry.path, depth + 1)}
        </div>
      );
    });
  };

  const breadcrumbs = activePath ? activePath.split("/") : [];

  return (
    <div className="code-app">
      <header className="code-topbar">
        <div className="code-topbar-left">
          <Code2 size={16} className="code-topbar-brand-icon" />
          <strong className="code-topbar-title" title={cwd}>
            {title || baseName(cwd)}
          </strong>
        </div>

        <div className="code-topbar-right">
          {statusHint && <span className="code-status-flash">{statusHint}</span>}
          <Button size="sm" icon={<Home size={13} />} onClick={() => void backend.closeCodeWindow()}>
            返回工作台
          </Button>
        </div>
      </header>

      <div className="code-body">
        <aside className="code-sidebar" style={{ width: sidebarWidth }}>
          <div className="code-sidebar-head">
            <span>资源管理器</span>
            <div className="code-sidebar-actions">
              <IconButton size="sm" label="全部折叠" icon={<FoldVertical size={13} />} onClick={collapseAll} />
              <IconButton size="sm" label="刷新目录" icon={<RefreshCw size={13} />} onClick={() => void loadDir("")} />
            </div>
          </div>

          <div className="code-sidebar-filter">
            <Search size={13} className="code-filter-icon" />
            <input
              type="text"
              value={treeFilter}
              placeholder="过滤文件…"
              aria-label="过滤文件"
              onChange={(e) => setTreeFilter(e.target.value)}
            />
            {treeFilter && (
              <IconButton size="xs" label="清空过滤" icon={<X size={11} />} onClick={() => setTreeFilter("")} />
            )}
          </div>

          <div className="code-tree" ref={treeRef}>
            {treeError ? (
              <div className="code-tree-empty">{treeError}</div>
            ) : filteredFiles !== null ? (
              filteredFiles.length === 0 ? (
                <div className="code-tree-empty">未找到匹配文件</div>
              ) : (
                filteredFiles.map((rel) => {
                  const ext = rel.split(".").pop()?.toLowerCase() ?? "";
                  return (
                    <button
                      key={rel}
                      type="button"
                      className={cx(
                        "code-tree-row code-tree-flat",
                        activePath === rel && "is-active",
                        treeMenu?.relPath === rel && "is-context",
                      )}
                      title={rel}
                      onPointerDown={(e) => dragCodePath(e, `${cwd}/${rel}`)}
                      onContextMenu={(e) => openTreeMenu(e, rel)}
                      onClick={() => void openFile(rel)}
                    >
                      <FileCode2
                        size={14}
                        className="code-tree-file"
                        style={{ color: EXT_COLOR[ext] ?? "var(--g500)" }}
                      />
                      <span className="code-tree-name">{baseName(rel)}</span>
                      <span className="code-tree-dir">{rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : ""}</span>
                    </button>
                  );
                })
              )
            ) : (
              renderTree("", 0)
            )}
          </div>
        </aside>

        <ResizeHandle
          label="调整侧边栏宽度"
          value={sidebarWidth}
          min={180}
          max={520}
          onChange={setSidebarWidth}
          onReset={() => setSidebarWidth(268)}
        />

        <main className="code-main">
          {tabs.length > 0 && (
            <div className="code-tabs" role="tablist">
              {tabs.map((tab) => {
                const ext = tab.name.split(".").pop()?.toLowerCase() ?? "";
                const active = tab.path === activePath;
                return (
                  <div
                    key={tab.path}
                    role="tab"
                    aria-selected={active}
                    className={cx("code-tab", active && "is-active")}
                    title={tab.path}
                    onClick={() => void openFile(tab.path)}
                    onMouseDown={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        closeTab(tab.path);
                      }
                    }}
                  >
                    <FileCode2 size={13} style={{ color: EXT_COLOR[ext] ?? "var(--g500)", flex: "none" }} />
                    <span className="code-tab-name">{tab.name}</span>
                    <button
                      type="button"
                      className="code-tab-close"
                      aria-label={`关闭 ${tab.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        closeTab(tab.path);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {activePath && (
            <div className="code-breadcrumbs">
              {breadcrumbs.map((part, idx) => (
                <span key={`${part}-${idx}`} className="code-crumb">
                  {idx > 0 && <ChevronRight size={12} className="code-crumb-sep" />}
                  <span className={idx === breadcrumbs.length - 1 ? "is-last" : undefined}>{part}</span>
                </span>
              ))}
            </div>
          )}

          <div className="code-editor-scroll" ref={codeScrollRef} onClick={(e) => void handleCodeClick(e)}>
            {!activeTab ? (
              <div className="code-empty">
                <FileText size={32} className="code-empty-icon" />
                <strong>{title || baseName(cwd)}</strong>
                <p>从左侧项目结构树选择文件查看代码，或按 ⌘P 快速搜索文件</p>
                <p className="code-empty-sub">支持 C#、TypeScript、JavaScript、Java 点击方法名跳转定义</p>
              </div>
            ) : activeTab.loading ? (
              <div className="code-empty">
                <Indicator variant="loading" />
                <p>正在加载文件…</p>
              </div>
            ) : activeTab.error ? (
              <div className="code-empty">
                <p className="code-error">{activeTab.error}</p>
              </div>
            ) : activeTab.file?.binary ? (
              <div className="code-empty">
                <FileText size={28} className="code-empty-icon" />
                <p>当前文件为二进制文件，暂不支持文本预览。</p>
              </div>
            ) : highlighted ? (
              <div className="code-lines" role="region" aria-label={activeTab.name}>
                {activeTab.file?.truncated && (
                  <div className="code-truncated-banner">文件较大，当前仅显示前 2MB 内容。</div>
                )}
                <table className="code-table">
                  <tbody>
                    {highlighted.lines.map((html, idx) => {
                      const lineNo = idx + 1;
                      const isTarget = highlightLine?.path === activeTab.path && highlightLine.line === lineNo;
                      return (
                        <tr
                          key={lineNo}
                          data-line={lineNo}
                          className={cx("code-row", isTarget && "is-jumped")}
                        >
                          <td className="code-ln">{lineNo}</td>
                          <td
                            className="code-src"
                            dangerouslySetInnerHTML={{ __html: html || "\u200B" }}
                          />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>

          <footer className="code-statusbar">
            <span>{activePath ? activePath : cwd}</span>
            <div className="code-statusbar-right">
              {highlighted?.jumpable && <span>点击方法名跳转定义</span>}
              {highlighted && <span>{highlighted.lines.length} 行</span>}
              {highlighted && <span>{highlighted.label}</span>}
              <span>UTF-8</span>
            </div>
          </footer>
        </main>
      </div>

      {treeMenu && (
        <div
          className="code-context-menu"
          role="menu"
          aria-label="路径操作"
          style={{ left: treeMenu.x, top: treeMenu.y }}
        >
          <button
            type="button"
            role="menuitem"
            className="code-context-item"
            onClick={() => void copyTreePath("relative")}
          >
            <Copy size={13} />
            <span>复制项目内路径</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="code-context-item"
            onClick={() => void copyTreePath("absolute")}
          >
            <Link2 size={13} />
            <span>复制绝对路径</span>
          </button>
        </div>
      )}

      {defPicker && (
        <div className="code-def-picker" style={{ left: defPicker.x, top: defPicker.y }}>
          <div className="code-def-picker-head">
            <span>
              <strong>{defPicker.symbol}</strong> · 找到 {defPicker.items.length} 处定义
            </span>
            <IconButton size="xs" label="关闭" icon={<X size={12} />} onClick={() => setDefPicker(null)} />
          </div>
          <div className="code-def-picker-list">
            {defPicker.items.map((item, idx) => (
              <button
                key={`${item.path}:${item.line}:${idx}`}
                type="button"
                className="code-def-item"
                onClick={() => {
                  setDefPicker(null);
                  void openFile(item.path, item.line, true);
                }}
              >
                <div className="code-def-item-top">
                  <span className="code-def-kind">{KIND_LABEL[item.kind] ?? item.kind}</span>
                  <span className="code-def-path">
                    {item.path}:{item.line}
                  </span>
                </div>
                <code className="code-def-preview">{item.preview}</code>
              </button>
            ))}
          </div>
        </div>
      )}

      {quickOpen && (
        <div className="code-quick-backdrop" onClick={() => setQuickOpen(false)}>
          <div className="code-quick-modal" onClick={(e) => e.stopPropagation()}>
            <div className="code-quick-input-wrap">
              <Search size={14} className="code-filter-icon" />
              <input
                autoFocus
                type="text"
                value={quickQuery}
                placeholder="输入文件名或路径关键字快速打开…"
                onChange={(e) => setQuickQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" && quickResults.length > 0) {
                    e.preventDefault();
                    setQuickActive((cur) => (cur + 1) % quickResults.length);
                  } else if (e.key === "ArrowUp" && quickResults.length > 0) {
                    e.preventDefault();
                    setQuickActive((cur) => (cur - 1 + quickResults.length) % quickResults.length);
                  } else if (e.key === "Enter" && quickResults[quickActive]) {
                    e.preventDefault();
                    const chosen = quickResults[quickActive];
                    setQuickOpen(false);
                    void openFile(chosen);
                  } else if (e.key === "Escape") {
                    setQuickOpen(false);
                  }
                }}
              />
            </div>
            <div className="code-quick-list">
              {quickResults.length === 0 ? (
                <div className="code-tree-empty">没有匹配的文件</div>
              ) : (
                quickResults.map((rel, idx) => {
                  const ext = rel.split(".").pop()?.toLowerCase() ?? "";
                  return (
                    <button
                      key={rel}
                      type="button"
                      className={cx("code-quick-item", idx === quickActive && "is-active")}
                      onMouseEnter={() => setQuickActive(idx)}
                      onClick={() => {
                        setQuickOpen(false);
                        void openFile(rel);
                      }}
                    >
                      <FileCode2 size={14} style={{ color: EXT_COLOR[ext] ?? "var(--g500)", flex: "none" }} />
                      <strong>{baseName(rel)}</strong>
                      <span>{rel}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
