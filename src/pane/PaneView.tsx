import { lazy, Suspense, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeftRight, EyeOff, FolderOpen, GitBranch, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, Plus, SquareTerminal, X } from "lucide-react";
import { Chat } from "../chat/Chat";
import { STATUS_LABEL, StatusDot } from "../components/Agent";
import { AGENTS, projectName } from "../agents";
import { backend } from "../backend";
import { paneCwd, useStore } from "../store";
import type { Pane } from "../types";
import { Badge, ConfirmDialog, IconButton, Indicator, Surface, cx } from "../ui";
import { PaneSetup } from "./PaneSetup";
import { SessionList } from "./SessionList";

import { TerminalPane, toggleTerminal, useDocks } from "../terminal/state";

const TerminalDock = lazy(() => import("../terminal/TerminalDock"));

export function PaneView({
  pane,
  dragging,
  selected,
  onActivate,
  onDragStart,
}: {
  pane: Pane;
  dragging: boolean;
  selected: boolean;
  onActivate: () => void;
  onDragStart: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const session = useStore((s) => (pane.sessionId ? s.sessions[pane.sessionId] : undefined));
  const maximized = useStore((s) => s.maximized === pane.id);
  const { closePane, hidePane, updatePane, toggleMaximize, newSession, setError } = useStore.getState();
  const dock = useDocks((state) => state[pane.id]);
  const liveCount = dock?.tabs.filter((t) => t.status !== "exited").length ?? 0;
  const [closing, setClosing] = useState(false);
  const [switching, setSwitching] = useState(false);

  const cwd = paneCwd(pane);
  const treeName = pane.worktreePath && projectName(cwd);
  const prefix = pane.projectPath && projectName(pane.projectPath) + "--";
  const bound = pane.agent && pane.projectPath;
  const showSetup = !bound || switching;

  return (
    <Surface
      variant="glass"
      role="region"
      className={cx("pane", dragging && "dragging", selected && "is-selected")}
      aria-label={bound ? `${AGENTS[pane.agent!].name} · ${projectName(pane.projectPath!)}` : "新面板"}
      data-pane={pane.id}
      data-session={pane.sessionId ?? undefined}
      onPointerDownCapture={onActivate}
      onFocusCapture={onActivate}
    >
      <header
        className="pane-header"
        onPointerDown={onDragStart}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest("button")) toggleMaximize(pane.id);
        }}
      >
        {bound ? (
          <>
            <IconButton
              label={pane.sidebarOpen ? "收起会话列表" : "展开会话列表"}
              icon={pane.sidebarOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
              onClick={() => updatePane(pane.id, { sidebarOpen: !pane.sidebarOpen })}
            />
            <div className="pane-title">
              <strong title={cwd}>
                {projectName(pane.projectPath!)}
                {treeName && (
                  <span className="tree-tag">
                    {" "}<GitBranch size={12} /> {prefix && treeName.startsWith(prefix) ? treeName.slice(prefix.length) : treeName}
                  </span>
                )}
              </strong>
              <span className="pane-sub">
                <Badge className="agent-tag">{AGENTS[pane.agent!].name}</Badge>
                {session && session.status !== "idle" && (
                  <em className={`pane-state ${session.status}`}>
                    <StatusDot status={session.status} />
                    {STATUS_LABEL[session.status]}
                  </em>
                )}
              </span>
            </div>
          </>
        ) : (
          <div className="pane-title">
            <strong>新面板</strong>
            <span>选择 Agent 和项目</span>
          </div>
        )}

        <div className="pane-actions">
          {bound && !switching && (
            <IconButton
              label={dock?.open ? "收起终端" : "打开终端"}
              title={`终端 (Ctrl + 反引号)${liveCount ? " · " + liveCount + " 个运行中" : ""}`}
              active={dock?.open}
              className={liveCount && !dock?.open ? "terminal-running" : undefined}
              icon={<SquareTerminal size={15} />}
              onClick={() => toggleTerminal(pane.id, cwd)}
            />
          )}
          {bound && (
            <IconButton
              label="打开工作目录"
              title={`打开工作目录：${cwd}`}
              icon={<FolderOpen size={14} />}
              onClick={() => void backend.openPath(cwd).catch((e) => setError(String(e)))}
            />
          )}
          {bound && <IconButton label="隐藏面板" icon={<EyeOff size={14} />} onClick={() => hidePane(pane.id)} />}
          {bound && !pane.sidebarOpen && (
            <IconButton label="新建会话" icon={<Plus size={15} />} onClick={() => newSession(pane.id)} />
          )}
          {bound && (
            <IconButton
              label="切换 Agent、项目或工作目录"
              icon={<ArrowLeftRight size={14} />}
              active={switching}
              onClick={() => setSwitching((v) => !v)}
            />
          )}
          <IconButton
            label={maximized ? "退出全屏" : "全屏"}
            title={maximized ? "退出全屏 (Esc)" : "全屏"}
            icon={maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            onClick={() => toggleMaximize(pane.id)}
          />
          <IconButton label="关闭面板" icon={<X size={15} />} onClick={() => liveCount ? setClosing(true) : closePane(pane.id)} />
        </div>
      </header>

      <ConfirmDialog open={closing} title="关闭面板" confirmLabel="结束终端并关闭"
        onCancel={() => setClosing(false)} onConfirm={() => closePane(pane.id)}>
        此面板有 {liveCount} 个终端正在运行。关闭会结束其中的进程，隐藏面板可以保留它们。
      </ConfirmDialog>
      {showSetup ? (
        <PaneSetup pane={pane} onDone={() => setSwitching(false)} onCancel={bound ? () => setSwitching(false) : undefined} />
      ) : session ? (
        <div className="pane-body">
          {pane.sidebarOpen && <SessionList pane={pane} />}
          <div className={cx("pane-workspace", dock?.expanded && "terminal-expanded")}>
            <TerminalPane.Provider value={pane.id}>
              <Chat paneId={pane.id} key={session.id} session={session} />
            </TerminalPane.Provider>
            {dock?.open && (
              <Suspense fallback={<div className="pane-loading">正在加载终端…</div>}>
                <TerminalDock pane={pane} />
              </Suspense>
            )}
          </div>
        </div>
      ) : (
        <div className="pane-loading">
          <Indicator variant="loading" />
          正在连接 {AGENTS[pane.agent!].name}…
        </div>
      )}
    </Surface>
  );
}
