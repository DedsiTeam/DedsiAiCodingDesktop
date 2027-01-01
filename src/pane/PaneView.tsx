import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Code2, Download, FolderOpen, GitBranch, Maximize2, Minimize2, PanelBottomClose, PanelLeftClose, PanelLeftOpen, SquareTerminal, X } from "lucide-react";
import { Chat } from "../chat/Chat";
import { sessionToMarkdown, suggestedMarkdownFilename } from "../chat/exportMarkdown";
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
  onDragStart,
}: {
  pane: Pane;
  dragging: boolean;
  onDragStart: (e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const session = useStore((s) => (pane.sessionId ? s.sessions[pane.sessionId] : undefined));
  const maximized = useStore((s) => s.maximized === pane.id);
  const { closePane, hidePane, updatePane, toggleMaximize, setError } = useStore.getState();
  const dock = useDocks((state) => state[pane.id]);
  const liveCount = dock?.tabs.filter((t) => t.status !== "exited").length ?? 0;
  const [closing, setClosing] = useState(false);
  const [exported, setExported] = useState(false);
  const exportTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(exportTimerRef.current), []);

  const handleExportMarkdown = async () => {
    if (!session || !session.loaded || session.items.length === 0) return;
    try {
      const target = await backend.saveFile(
        "导出对话为 Markdown",
        suggestedMarkdownFilename(session),
        "Markdown 文档",
        ["md"],
      );
      if (!target) return;
      const md = sessionToMarkdown(session);
      await backend.canvasSaveExport(target, md, false);
      setExported(true);
      clearTimeout(exportTimerRef.current);
      exportTimerRef.current = setTimeout(() => setExported(false), 1500);
    } catch (e) {
      setError(`导出 Markdown 失败：${String(e)}`);
    }
  };

  const cwd = paneCwd(pane);
  const treeName = pane.worktreePath && projectName(cwd);
  const prefix = pane.projectPath && projectName(pane.projectPath) + "--";
  const bound = pane.agent && pane.projectPath;
  const showSetup = !bound;

  return (
    <Surface
      variant="glass"
      role="region"
      className={cx("pane", dragging && "dragging")}
      aria-label={bound ? `${AGENTS[pane.agent!].name} · ${projectName(pane.projectPath!)}` : "新面板"}
      data-pane={pane.id}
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
            <div className="pane-title">
              <strong title={cwd}>
                {projectName(pane.projectPath!)}
                {treeName && (
                  <span className="tree-tag">
                    {" "}<GitBranch size={12} /> {prefix && treeName.startsWith(prefix) ? treeName.slice(prefix.length) : treeName}
                  </span>
                )}
              </strong>
              {session && session.status !== "idle" && (
                <span className="pane-sub">
                  <em className={`pane-state ${session.status}`}>
                    <StatusDot status={session.status} />
                    {STATUS_LABEL[session.status]}
                  </em>
                </span>
              )}
            </div>
            <div className="pane-agent-center">
              <Badge className="agent-tag">{AGENTS[pane.agent!].name}</Badge>
            </div>
          </>
        ) : (
          <div className="pane-title">
            <strong>新面板</strong>
          </div>
        )}

        <div className="pane-actions">
          {bound && (
            <IconButton
              label="查看代码（新窗口）"
              title={`在新窗口查看代码：${cwd}`}
              icon={<Code2 size={15} />}
              onClick={() => void backend.openCodeWindow(cwd, projectName(pane.projectPath!)).catch((e) => setError(String(e)))}
            />
          )}
          {bound && (
            <IconButton
              label={dock?.open ? "收起终端" : "打开终端"}
              title={`终端 (Ctrl + 反引号)${liveCount ? " · " + liveCount + " 个运行中" : ""}`}
              active={dock?.open}
              className={liveCount && !dock?.open ? "terminal-running" : undefined}
              icon={<SquareTerminal size={15} />}
              onClick={() => toggleTerminal(pane.id, cwd)}
            />
          )}
          {bound && session && session.loaded && session.items.length > 0 && (
            <IconButton
              label={exported ? "已导出 Markdown" : "导出对话为 Markdown"}
              title={exported ? "已导出 Markdown" : "导出对话为 Markdown"}
              icon={exported ? <Check size={14} /> : <Download size={14} />}
              onClick={() => void handleExportMarkdown()}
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
          {bound && <IconButton label="隐藏面板" icon={<PanelBottomClose size={14} />} onClick={() => hidePane(pane.id)} />}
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
        <PaneSetup pane={pane} onDone={() => {}} />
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
