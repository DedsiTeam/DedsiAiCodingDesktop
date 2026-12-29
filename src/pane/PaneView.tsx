import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeftRight, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, Plus, X } from "lucide-react";
import { Chat } from "../chat/Chat";
import { AgentMark, STATUS_LABEL, StatusDot } from "../components/Agent";
import { AGENTS, projectName } from "../agents";
import { useStore } from "../store";
import type { Pane } from "../types";
import { IconButton, Indicator, Surface, cx } from "../ui";
import { PaneSetup } from "./PaneSetup";
import { SessionList } from "./SessionList";

export function PaneView({
  pane,
  fixedWidth,
  dragging,
  onDragStart,
}: {
  pane: Pane;
  fixedWidth: boolean;
  dragging: boolean;
  onDragStart: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const session = useStore((s) => (pane.sessionId ? s.sessions[pane.sessionId] : undefined));
  const maximized = useStore((s) => s.maximized === pane.id);
  const { closePane, updatePane, toggleMaximize, newSession } = useStore.getState();
  const [switching, setSwitching] = useState(false);

  const bound = pane.agent && pane.projectPath;
  const showSetup = !bound || switching;

  return (
    <Surface
      variant="glass"
      role="region"
      className={cx("pane", dragging && "dragging")}
      style={fixedWidth && pane.customWidth ? { width: pane.width } : undefined}
      aria-label={bound ? `${AGENTS[pane.agent!].name} · ${projectName(pane.projectPath!)}` : "新面板"}
      data-session={pane.sessionId ?? undefined}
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
            <AgentMark agent={pane.agent!} />
            <div className="pane-title">
              <strong>{projectName(pane.projectPath!)}</strong>
              <span className="pane-sub">
                {AGENTS[pane.agent!].name}
                {pane.worktreePath && <em className="pane-state">隔离</em>}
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
          {bound && !pane.sidebarOpen && (
            <IconButton label="新建会话" icon={<Plus size={15} />} onClick={() => newSession(pane.id)} />
          )}
          {bound && (
            <IconButton
              label="切换 Agent 或项目"
              icon={<ArrowLeftRight size={14} />}
              active={switching}
              onClick={() => setSwitching((v) => !v)}
            />
          )}
          <IconButton
            label={maximized ? "还原" : "最大化"}
            icon={maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            onClick={() => toggleMaximize(pane.id)}
          />
          <IconButton label="关闭面板" icon={<X size={15} />} onClick={() => closePane(pane.id)} />
        </div>
      </header>

      {showSetup ? (
        <PaneSetup pane={pane} onDone={() => setSwitching(false)} onCancel={bound ? () => setSwitching(false) : undefined} />
      ) : session ? (
        <div className="pane-body">
          {pane.sidebarOpen && <SessionList pane={pane} />}
          <Chat key={session.id} session={session} />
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
