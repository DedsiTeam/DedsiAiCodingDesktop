import { useEffect, useRef } from "react";
import { AGENTS, projectName } from "../agents";
import { AgentMark } from "../components/Agent";
import { useStore } from "../store";
import { isInteraction, type Session } from "../types";
import { Button, EmptyState, Indicator } from "../ui";
import { ChatItemView } from "./ChatItemView";
import { Composer } from "./Composer";

export function Chat({ session }: { session: Session }) {
  const { send, loadSession } = useStore.getState();
  const scrollRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [session.items, session.status]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const submit = (text: string, images: string[]) => {
    stick.current = true;
    void send(session.id, text, images);
  };

  const last = session.items[session.items.length - 1];
  const pending =
    session.status === "running" &&
    (!last ||
      last.kind === "user" ||
      (last.kind === "tool" && last.status !== "running") ||
      (isInteraction(last) && !!last.decision));

  return (
    <div className="chat">
      <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
        {!session.loaded ? (
          <div className="chat-empty">
            {session.loadError ? (
              <EmptyState title="会话加载失败" description={session.loadError}>
                <Button onClick={() => loadSession(session.id)}>重试</Button>
              </EmptyState>
            ) : (
              <div className="chat-pending">
                <Indicator variant="loading" />
                正在加载会话…
              </div>
            )}
          </div>
        ) : session.items.length === 0 ? (
          <div className="chat-empty">
            <EmptyState
              icon={<AgentMark agent={session.agent} size={40} />}
              title={AGENTS[session.agent].name}
              description={`在 ${projectName(session.projectPath)} 中开始新会话`}
            />
          </div>
        ) : (
          <div className="chat-items">
            {session.items.map((item) => (
              <ChatItemView key={item.id} item={item} sessionId={session.id} />
            ))}
            {pending && (
              <div className="chat-pending">
                <Indicator variant="loading" />
                处理中…
              </div>
            )}
          </div>
        )}
      </div>
      <Composer session={session} onSend={submit} />
    </div>
  );
}
