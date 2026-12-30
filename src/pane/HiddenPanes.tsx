import { Eye } from "lucide-react";
import { AGENTS, projectName } from "../agents";
import { STATUS_LABEL, StatusDot } from "../components/Agent";
import { useStore } from "../store";
import { Button } from "../ui";

const reveal = (id: string) => {
  useStore.getState().showPanes([id]);
  requestAnimationFrame(() => {
    document.querySelector(`[data-pane="${CSS.escape(id)}"]`)?.scrollIntoView({ inline: "nearest", block: "nearest" });
  });
};

/** Bar of hidden panes; clicking one brings it back. */
export function HiddenPanes() {
  const panes = useStore((s) => s.panes);
  const sessions = useStore((s) => s.sessions);
  const hiddenPanes = panes.filter((p) => p.hidden);
  const isRunning = (pane: (typeof hiddenPanes)[number]) => {
    const session = pane.sessionId ? sessions[pane.sessionId] : undefined;
    return session?.status === "running";
  };
  const hidden = [...hiddenPanes.filter(isRunning), ...hiddenPanes.filter((pane) => !isRunning(pane))];
  if (!hidden.length) return null;

  return (
    <nav className="hidden-panes" aria-label="已隐藏的面板">
      <div className="hidden-panes__list">
        {hidden.map((p) => {
          const session = p.sessionId ? sessions[p.sessionId] : undefined;
          const status = session && session.status !== "idle" ? session.status : null;
          const name = p.agent && p.projectPath ? `${projectName(p.worktreePath || p.projectPath)} · ${AGENTS[p.agent].name}` : "新面板";
          const detail = [name, session?.title, status && STATUS_LABEL[status]].filter(Boolean).join(" · ");
          return (
            <Button
              key={p.id}
              size="sm"
              icon={status ? <StatusDot status={status} /> : <Eye size={13} />}
              title={`打开面板：${detail}`}
              aria-label={`打开面板：${detail}`}
              onClick={() => reveal(p.id)}
            >
              {name}
              {status && <span className="hidden-panes__status">{STATUS_LABEL[status]}</span>}
            </Button>
          );
        })}
      </div>
      {hidden.length > 1 && hidden.length < panes.length && (
        <Button size="sm" variant="ghost" onClick={() => useStore.getState().showPanes()}>
          全部打开
        </Button>
      )}
    </nav>
  );
}
