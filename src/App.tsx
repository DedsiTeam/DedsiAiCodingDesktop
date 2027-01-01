import { Suspense, lazy, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { PanelBottomOpen, Plus } from "lucide-react";
import type { TodoItemRecord } from "./backend";
import { StatusDot } from "./components/Agent";
import { RailIcon } from "./components/RailIcon";
import logo from "./assets/logo.png";
import { HiddenPanes } from "./pane/HiddenPanes";
import { PaneView } from "./pane/PaneView";
import { QuotaPanel } from "./QuotaPanel";
import { paneCwd, useStore } from "./store";
import { closeTerminals, toggleTerminal, useDocks } from "./terminal/state";
import { Avatar, Badge, Button, EmptyState, IconButton, Surface, Toast, cx } from "./ui";

const TodoWorkspace = lazy(() => import("./todos/TodoWorkspace").then((m) => ({ default: m.TodoWorkspace })));
const CanvasWorkspace = lazy(() => import("./canvas/CanvasWorkspace").then((m) => ({ default: m.CanvasWorkspace })));
const SettingsWorkspace = lazy(() => import("./SettingsPanel").then((m) => ({ default: m.SettingsWorkspace })));
const GitWorkspace = lazy(() => import("./GitPanel").then((m) => ({ default: m.GitWorkspace })));
const PromptWorkspace = lazy(() => import("./PromptPanel").then((m) => ({ default: m.PromptWorkspace })));
const MarkdownWorkspace = lazy(() =>
  import("./markdown/MarkdownWorkspace").then((m) => ({ default: m.MarkdownWorkspace })),
);

type OverlayWorkspace = "todos" | "canvas" | "settings" | "git" | "prompts" | "markdown";

const closeError = () => useStore.getState().setError(null);

const GAP = 12;

export default function App() {
  const ready = useStore((s) => s.ready);
  const error = useStore((s) => s.error);
  const panes = useStore((s) => s.panes);
  const sessions = useStore((s) => s.sessions);
  const maximized = useStore((s) => s.maximized);
  const { addPane, showPanes, movePane, focusSession } = useStore.getState();

  const rowRef = useRef<HTMLDivElement>(null);
  const lastPaneRef = useRef<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<OverlayWorkspace | null>(null);
  const [leavingWorkspace, setLeavingWorkspace] = useState<OverlayWorkspace | null>(null);
  const [workspaceEntered, setWorkspaceEntered] = useState(false);
  const all = Object.values(sessions);
  const running = all.filter((s) => s.status === "running");
  const waiting = all.filter((s) => s.status === "waiting");

  const toggleWorkspace = (target: OverlayWorkspace) => {
    if (workspace === target) {
      setWorkspace(null);
      setWorkspaceEntered(false);
      setLeavingWorkspace(target);
      return;
    }
    setLeavingWorkspace(null);
    setWorkspaceEntered(false);
    setWorkspace(target);
  };

  const closeWorkspace = () => {
    if (!workspace) return;
    const cur = workspace;
    setWorkspace(null);
    setWorkspaceEntered(false);
    setLeavingWorkspace(cur);
  };

  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (prevCount.current !== null && panes.length > prevCount.current) {
      const row = rowRef.current;
      row?.scrollTo({ left: row.scrollWidth, top: row.scrollHeight, behavior: "smooth" });
    }
    prevCount.current = panes.length;
  }, [panes.length, ready]);

  const shownCount = panes.filter((pane) => !pane.hidden).length;
  const soloPane = useRef<string | null>(null);
  useEffect(() => {
    rowRef.current?.scrollTo({ left: 0, top: 0 });
  }, [shownCount]);

  useEffect(() => {
    if (!ready) return;
    if (shownCount !== 1) {
      soloPane.current = null;
      return;
    }
    const only = panes.find((pane) => !pane.hidden);
    if (!only || soloPane.current === only.id) return;
    soloPane.current = only.id;
    if (useStore.getState().maximized !== only.id) useStore.setState({ maximized: only.id });
  }, [ready, shownCount, panes]);

  useEffect(() => {
    const slidingIn = workspace !== null && !workspaceEntered;
    if (!leavingWorkspace && !slidingIn) return;
    const finish = () => {
      if (leavingWorkspace) setLeavingWorkspace(null);
      else setWorkspaceEntered(true);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    const timer = window.setTimeout(finish, 360);
    return () => window.clearTimeout(timer);
  }, [workspace, leavingWorkspace, workspaceEntered]);

  useEffect(() => {
    if (!maximized) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.repeat) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      event.preventDefault();
      const store = useStore.getState();
      if (store.maximized === maximized) store.toggleMaximize(maximized);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      rowRef.current?.querySelector<HTMLElement>(`[data-pane="${CSS.escape(maximized)}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
  }, [maximized]);

  useEffect(() => {
    const remember = (e: Event) => {
      const id = (e.target as Element)?.closest?.<HTMLElement>("[data-pane]")?.dataset.pane;
      if (id) lastPaneRef.current = id;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.code !== "Backquote" || e.repeat || e.isComposing) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const row = rowRef.current;
      const visible = Array.from(row?.querySelectorAll<HTMLElement>("[data-pane][data-session]") ?? []);
      const target = visible.find((el) => el.dataset.pane === lastPaneRef.current) ?? visible[0];
      const pane = useStore.getState().panes.find((p) => p.id === target?.dataset.pane);
      if (!pane || !target?.querySelector(".pane-workspace")) return;
      e.preventDefault();
      e.stopPropagation();
      toggleTerminal(pane.id, paneCwd(pane));
    };
    document.addEventListener("focusin", remember);
    document.addEventListener("pointerdown", remember);
    document.addEventListener("keydown", onKey, true);
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.panes === prev.panes) return;
      for (const id of Object.keys(useDocks.getState())) {
        if (!state.panes.some((p) => p.id === id)) closeTerminals(id);
      }
    });
    return () => {
      document.removeEventListener("focusin", remember);
      document.removeEventListener("pointerdown", remember);
      document.removeEventListener("keydown", onKey, true);
      unsubscribe();
    };
  }, []);

  const startDrag = (id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || maximized) return;
    if ((e.target as HTMLElement).closest("button")) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;

    const move = (ev: PointerEvent) => {
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
        active = true;
        setDragging(id);
      }
      const row = rowRef.current;
      if (!row) return;
      const els = Array.from(row.querySelectorAll<HTMLElement>(".pane"));
      const target = els.findIndex((el) => {
        const r = el.getBoundingClientRect();
        const inX = ev.clientX >= r.left - GAP / 2 && ev.clientX <= r.right + GAP / 2;
        const inY = ev.clientY >= r.top - GAP / 2 && ev.clientY <= r.bottom + GAP / 2;
        return inX && inY;
      });
      if (target < 0) return;
      // DOM indexes skip hidden panes, so map the target back to its place in the full list.
      const list = useStore.getState().panes;
      const to = list.findIndex((p) => p.id === els[target].dataset.pane);
      if (to < 0 || to === list.findIndex((p) => p.id === id)) return;
      movePane(id, to);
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

  const shown = panes.filter((p) => !p.hidden);
  const visible = maximized ? shown.filter((p) => p.id === maximized) : shown;
  const mode = maximized ? "single" : shownCount >= 4 ? "grid" : shownCount === 3 ? "three" : shownCount === 2 ? "two" : "one";

  const handleAddPane = () => {
    if (workspace !== null) {
      setWorkspace(null);
      setLeavingWorkspace(null);
      setWorkspaceEntered(false);
    }
    addPane();
  };

  const handleDispatchTodo = (todo: TodoItemRecord) => {
    setWorkspace(null);
    setLeavingWorkspace(null);
    setWorkspaceEntered(false);

    const store = useStore.getState();
    const visiblePanes = store.panes.filter((p) => !p.hidden && (!store.maximized || p.id === store.maximized));
    let targetPane =
      visiblePanes.find((p) => p.id === lastPaneRef.current && p.sessionId) ??
      visiblePanes.find((p) => Boolean(p.sessionId));

    if (!targetPane) {
      const hiddenBound = store.panes.find((p) => p.hidden && p.sessionId);
      if (hiddenBound) {
        store.showPanes([hiddenBound.id]);
        targetPane = hiddenBound;
      }
    }

    if (!targetPane) {
      if (store.panes.length === 0) store.addPane();
      else if (store.panes.every((p) => p.hidden)) store.showPanes();
      store.setError("请先在对话面板中选择 Agent 和项目，再派发待办");
      return;
    }

    const targetPaneId = targetPane.id;
    lastPaneRef.current = targetPaneId;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        rowRef.current
          ?.querySelector<HTMLElement>(`[data-pane="${CSS.escape(targetPaneId)}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
        window.dispatchEvent(new CustomEvent("dispatch-todo", { detail: { paneId: targetPaneId, todo } }));
      });
    });
  };

  return (
    <div className={cx("app", maximized && !workspace && "is-fullscreen", dragging && "is-dragging")}>
      <header className="topbar">
        <button
          type="button"
          className={cx("brand", workspace === null && "is-active")}
          aria-label="返回 AI 对话面板"
          title={
            workspace !== null
              ? "返回 AI 对话面板"
              : import.meta.env.DEV
                ? "DedsiAiCoding Dev"
                : "DedsiAiCoding"
          }
          onClick={closeWorkspace}
        >
          <Avatar text="D" src={logo} size={28} />
          <span className="brand-name">{import.meta.env.DEV ? "DedsiAiCoding Dev" : "DedsiAiCoding"}</span>
        </button>
        <div className="topbar-actions" role="group" aria-label="面板工具">
          <IconButton
            label="待办事项"
            active={workspace === "todos"}
            icon={<RailIcon name="todos" />}
            onClick={() => toggleWorkspace("todos")}
          />
          <IconButton
            label="无限画布"
            active={workspace === "canvas"}
            icon={<RailIcon name="canvas" />}
            onClick={() => toggleWorkspace("canvas")}
          />
          <IconButton label="新建面板" icon={<RailIcon name="plus" />} onClick={handleAddPane} />
          <div className="topbar-center">
            <QuotaPanel />
          </div>
          <IconButton
            label="Git 管理"
            active={workspace === "git"}
            icon={<RailIcon name="git" />}
            onClick={() => toggleWorkspace("git")}
          />
          <IconButton
            label="常用提示词"
            active={workspace === "prompts"}
            icon={<RailIcon name="prompts" />}
            onClick={() => toggleWorkspace("prompts")}
          />
          <IconButton
            label="Markdown"
            active={workspace === "markdown"}
            icon={<RailIcon name="markdown" />}
            onClick={() => toggleWorkspace("markdown")}
          />
        </div>
        <div className="topbar-status">
          {running.length > 0 && (
            <Badge
              icon={<StatusDot status="running" />}
              title={`${running.length} 个运行中`}
              aria-label={`${running.length} 个运行中，跳转到会话`}
              onClick={() => focusSession(running[0].id)}
            >
              {running.length}
            </Badge>
          )}
          {waiting.length > 0 && (
            <Badge
              variant="strong"
              icon={<StatusDot status="waiting" />}
              title={`${waiting.length} 个等待确认`}
              aria-label={`${waiting.length} 个等待确认，跳转到会话`}
              onClick={() => focusSession(waiting[0].id)}
            >
              {waiting.length}
            </Badge>
          )}
        </div>
        <div className="topbar-bottom">
          <IconButton
            label="设置"
            active={workspace === "settings"}
            icon={<RailIcon name="settings" />}
            onClick={() => toggleWorkspace("settings")}
          />
        </div>
      </header>

      <div
        className={cx(
          "app-main",
          workspace !== null && workspaceEntered && "is-overlay",
          (leavingWorkspace !== null || (workspace !== null && !workspaceEntered)) && "is-overlay-slide",
        )}
      >
        <Suspense fallback={null}>
          {(workspace === "todos" || leavingWorkspace === "todos") && (
            <TodoWorkspace
              leaving={leavingWorkspace === "todos"}
              onClose={closeWorkspace}
              onDispatchTodo={handleDispatchTodo}
              onSlideEnd={() => {
                if (leavingWorkspace === "todos") setLeavingWorkspace(null);
                else setWorkspaceEntered(true);
              }}
            />
          )}
          {(workspace === "canvas" || leavingWorkspace === "canvas") && (
            <CanvasWorkspace
              leaving={leavingWorkspace === "canvas"}
              onClose={closeWorkspace}
              onSlideEnd={() => {
                if (leavingWorkspace === "canvas") setLeavingWorkspace(null);
                else setWorkspaceEntered(true);
              }}
            />
          )}
          {(workspace === "settings" || leavingWorkspace === "settings") && (
            <SettingsWorkspace
              leaving={leavingWorkspace === "settings"}
              onClose={closeWorkspace}
              onSlideEnd={() => {
                if (leavingWorkspace === "settings") setLeavingWorkspace(null);
                else setWorkspaceEntered(true);
              }}
            />
          )}
          {(workspace === "git" || leavingWorkspace === "git") && (
            <GitWorkspace
              leaving={leavingWorkspace === "git"}
              onClose={closeWorkspace}
              onSlideEnd={() => {
                if (leavingWorkspace === "git") setLeavingWorkspace(null);
                else setWorkspaceEntered(true);
              }}
            />
          )}
          {(workspace === "prompts" || leavingWorkspace === "prompts") && (
            <PromptWorkspace
              leaving={leavingWorkspace === "prompts"}
              onClose={closeWorkspace}
              onSlideEnd={() => {
                if (leavingWorkspace === "prompts") setLeavingWorkspace(null);
                else setWorkspaceEntered(true);
              }}
            />
          )}
          {(workspace === "markdown" || leavingWorkspace === "markdown") && (
            <MarkdownWorkspace
              leaving={leavingWorkspace === "markdown"}
              onClose={closeWorkspace}
              onSlideEnd={() => {
                if (leavingWorkspace === "markdown") setLeavingWorkspace(null);
                else setWorkspaceEntered(true);
              }}
            />
          )}
        </Suspense>
        {!ready ? null : panes.length === 0 ? (
          <div className="empty-app">
            <Surface variant="glass" className="empty-card">
              <EmptyState
                icon={<Avatar text="D" src={logo} size={48} />}
                title="开始一个新面板"
                description="选择 Agent 和项目，多个会话可以并排同时运行。"
              >
                <Button variant="primary" icon={<Plus size={15} />} onClick={addPane}>
                  新建面板
                </Button>
              </EmptyState>
            </Surface>
          </div>
        ) : shown.length === 0 ? (
          <div className="empty-app">
            <Surface variant="glass" className="empty-card">
              <EmptyState
                icon={<Avatar text="D" src={logo} size={48} />}
                title={`${panes.length} 个面板已隐藏`}
                description="隐藏的面板会继续运行，可以随时重新打开。"
              >
                <div className="empty-actions">
                  <Button onClick={addPane}>新建面板</Button>
                  <Button variant="primary" icon={<PanelBottomOpen size={15} />} onClick={() => showPanes()}>
                    {panes.length > 1 ? "全部打开" : "打开面板"}
                  </Button>
                </div>
              </EmptyState>
            </Surface>
          </div>
        ) : (
          <main className={`pane-row layout-${mode}`} ref={rowRef}>
            {visible.map((pane) => (
              <PaneView
                key={pane.id}
                pane={pane}
                dragging={dragging === pane.id}
                onDragStart={(e) => startDrag(pane.id, e)}
              />
            ))}
          </main>
        )}
        {ready && !maximized && panes.length > 0 && <HiddenPanes />}
      </div>
      <Toast message={error} onClose={closeError} />
    </div>
  );
}
