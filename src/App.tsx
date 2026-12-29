import { Fragment, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Eye, Plus } from "lucide-react";
import { StatusDot } from "./components/Agent";
import { LayoutMenu } from "./LayoutMenu";
import { McpPanel } from "./McpPanel";
import { defaultPaneWidth } from "./agents";
import logo from "./assets/logo.png";
import { HiddenPanes } from "./pane/HiddenPanes";
import { PaneView } from "./pane/PaneView";
import { QuotaPanel } from "./QuotaPanel";
import { useStore } from "./store";
import { Avatar, Badge, Button, EmptyState, ResizeHandle, Surface, Toast, cx } from "./ui";

const closeError = () => useStore.getState().setError(null);

const MIN_WIDTH = 360;
const GAP = 12;

export default function App() {
  const ready = useStore((s) => s.ready);
  const error = useStore((s) => s.error);
  const panes = useStore((s) => s.panes);
  const sessions = useStore((s) => s.sessions);
  const maximized = useStore((s) => s.maximized);
  const layout = useStore((s) => s.layout);
  const { addPane, showPanes, updatePane, movePane, focusSession, setLayout } = useStore.getState();

  const rowRef = useRef<HTMLDivElement>(null);
  const [resizing, setResizing] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const resetWidths = () => {
    setSettling(true);
    useStore.getState().equalize();
    rowRef.current?.scrollTo({ left: 0, behavior: "smooth" });
    clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => setSettling(false), 320);
  };
  useEffect(() => () => clearTimeout(settleTimer.current), []);

  const isDefault = !maximized && panes.every((p) => !p.customWidth);

  const all = Object.values(sessions);
  const running = all.filter((s) => s.status === "running");
  const waiting = all.filter((s) => s.status === "waiting");

  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (prevCount.current !== null && panes.length > prevCount.current) {
      const row = rowRef.current;
      row?.scrollTo({ left: row.scrollWidth, top: row.scrollHeight, behavior: "smooth" });
    }
    prevCount.current = panes.length;
  }, [panes.length, ready]);

  useEffect(() => {
    rowRef.current?.scrollTo({ left: 0, top: 0 });
  }, [layout]);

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
        const inY = layout === "row" || (ev.clientY >= r.top - GAP / 2 && ev.clientY <= r.bottom + GAP / 2);
        return inX && inY;
      });
      if (target < 0) return;
      // DOM indexes skip hidden panes, so map the target back to its place in the full list.
      const list = useStore.getState().panes;
      const from = list.findIndex((p) => p.id === id);
      const to = list.findIndex((p) => p.id === els[target].dataset.pane);
      if (to < 0 || to === from) return;
      if (layout !== "row") {
        movePane(id, to);
        return;
      }
      // Swap only after crossing the neighbour's midpoint, so panes of different widths don't flicker.
      const r = els[target].getBoundingClientRect();
      const mid = r.left + r.width / 2;
      if ((to > from && ev.clientX > mid) || (to < from && ev.clientX < mid)) movePane(id, to);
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
  const mode = maximized ? "single" : layout;
  const newPaneButton = (
    <Button variant="primary" icon={<Plus size={15} />} onClick={addPane}>
      新建面板
    </Button>
  );

  return (
    <div className={cx("app", resizing && "is-resizing", dragging && "is-dragging", settling && "is-settling")}>
      <header className="topbar">
        <div className="brand">
          <Avatar text="D" src={logo} size={28} />
          <span className="brand-name">{import.meta.env.DEV ? "DedsiAi Dev" : "DedsiAi"}</span>
        </div>
        <div className="topbar-status">
          {running.length > 0 && (
            <Badge icon={<StatusDot status="running" />} title="跳转到会话" onClick={() => focusSession(running[0].id)}>
              {running.length} 个运行中
            </Badge>
          )}
          {waiting.length > 0 && (
            <Badge
              variant="strong"
              icon={<StatusDot status="waiting" />}
              title="跳转到会话"
              onClick={() => focusSession(waiting[0].id)}
            >
              {waiting.length} 个等待确认
            </Badge>
          )}
        </div>
        <div className="topbar-center">
          <QuotaPanel />
        </div>
        <div className="topbar-actions">
          <McpPanel />
          <LayoutMenu layout={layout} onChange={setLayout} onReset={resetWidths} isDefault={isDefault} />
          {newPaneButton}
        </div>
      </header>

      {!ready ? null : panes.length === 0 ? (
        <div className="empty-app">
          <Surface variant="glass" className="empty-card">
            <EmptyState
              icon={<Avatar text="D" src={logo} size={48} />}
              title="开始一个新面板"
              description="选择 Agent 和项目，多个会话可以并排同时运行。"
            >
              {newPaneButton}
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
              <Button variant="primary" icon={<Eye size={15} />} onClick={() => showPanes()}>
                {panes.length > 1 ? "全部打开" : "打开面板"}
              </Button>
            </EmptyState>
          </Surface>
        </div>
      ) : (
        <main className={`pane-row layout-${mode}`} ref={rowRef}>
          {visible.map((pane) => (
            <Fragment key={pane.id}>
              <PaneView
                pane={pane}
                fixedWidth={mode === "row"}
                dragging={dragging === pane.id}
                onDragStart={(e) => startDrag(pane.id, e)}
              />
              {mode === "row" && (
                <ResizeHandle
                  label="调整面板宽度"
                  value={pane.customWidth ? pane.width : defaultPaneWidth()}
                  min={MIN_WIDTH}
                  onChange={(width) => updatePane(pane.id, { width, customWidth: true })}
                  onReset={() => updatePane(pane.id, { customWidth: false })}
                  onActiveChange={setResizing}
                />
              )}
            </Fragment>
          ))}
        </main>
      )}
      {ready && <HiddenPanes />}
      <Toast message={error} onClose={closeError} />
    </div>
  );
}
