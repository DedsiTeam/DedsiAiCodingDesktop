import { useState } from "react";
import { PanelBottomClose, PanelBottomOpen, X } from "lucide-react";
import { AGENTS, projectName } from "../agents";
import { STATUS_LABEL, StatusDot } from "../components/Agent";
import { useStore } from "../store";
import { useDocks } from "../terminal/state";
import { ConfirmDialog, IconButton } from "../ui";
import { LayoutPicker } from "./LayoutPicker";

const reveal = (id: string) => {
  useStore.getState().showPanes([id]);
  requestAnimationFrame(() => {
    document.querySelector(`[data-pane="${CSS.escape(id)}"]`)?.scrollIntoView({ inline: "nearest", block: "nearest" });
  });
};

const liveTerminals = (id: string) => useDocks.getState()[id]?.tabs.filter((tab) => tab.status !== "exited").length ?? 0;

/** Bar of hidden panes; clicking one brings it back. */
export function HiddenPanes() {
  const panes = useStore((s) => s.panes);
  const sessions = useStore((s) => s.sessions);
  const hiddenPanes = panes.filter((p) => p.hidden);
  const visibleCount = panes.length - hiddenPanes.length;
  const [closing, setClosing] = useState<string | null>(null);
  const isRunning = (pane: (typeof hiddenPanes)[number]) => {
    const session = pane.sessionId ? sessions[pane.sessionId] : undefined;
    return session?.status === "running";
  };
  const hidden = [...hiddenPanes.filter(isRunning), ...hiddenPanes.filter((pane) => !isRunning(pane))];
  const closingLive = closing ? liveTerminals(closing) : 0;

  const requestClose = (id: string) => {
    if (liveTerminals(id)) setClosing(id);
    else useStore.getState().closePane(id);
  };

  return (
    <nav className="hidden-panes" aria-label="已隐藏的面板">
      <div className="hidden-panes__list">
        {hidden.map((p) => {
          const session = p.sessionId ? sessions[p.sessionId] : undefined;
          const status = session && session.status !== "idle" ? session.status : null;
          const name = p.agent && p.projectPath ? `${projectName(p.worktreePath || p.projectPath)} · ${AGENTS[p.agent].name}` : "新面板";
          const detail = [name, session?.title, status && STATUS_LABEL[status]].filter(Boolean).join(" · ");
          return (
            <div className="hidden-pane" key={p.id}>
              <button
                type="button"
                className="hidden-pane__open"
                title={`打开面板：${detail}`}
                aria-label={`打开面板：${detail}`}
                onClick={() => reveal(p.id)}
              >
                {status && <StatusDot status={status} />}
                <span>{name}</span>
                {status && <span className="hidden-panes__status">{STATUS_LABEL[status]}</span>}
              </button>
              <IconButton
                label={`关闭面板：${name}`}
                size="sm"
                icon={<X size={13} />}
                onClick={() => requestClose(p.id)}
              />
            </div>
          );
        })}
      </div>
      <div className="hidden-panes__actions">
        <LayoutPicker visibleCount={visibleCount} />
        <IconButton
          label="全部收起"
          size="sm"
          disabled={visibleCount === 0}
          icon={<PanelBottomClose size={15} />}
          onClick={() => useStore.getState().hidePanes()}
        />
        <IconButton
          label="全部打开"
          size="sm"
          disabled={hidden.length === 0}
          icon={<PanelBottomOpen size={15} />}
          onClick={() => useStore.getState().showPanes()}
        />
      </div>
      <ConfirmDialog
        open={!!closing}
        title="关闭面板"
        confirmLabel="结束终端并关闭"
        onCancel={() => setClosing(null)}
        onConfirm={() => {
          if (closing) useStore.getState().closePane(closing);
          setClosing(null);
        }}
      >
        此面板有 {closingLive} 个终端正在运行。关闭会结束其中的进程。
      </ConfirmDialog>
    </nav>
  );
}
