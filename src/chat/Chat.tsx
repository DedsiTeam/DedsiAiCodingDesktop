import { useEffect, useRef } from "react";
import { ListTree } from "lucide-react";
import { AGENTS, projectName, sessionCwd } from "../agents";
import { AgentMark } from "../components/Agent";
import { useStore } from "../store";
import { isInteraction, type ChatItem, type Session } from "../types";
import { Button, Collapsible, EmptyState, Indicator } from "../ui";
import { ChatItemView } from "./ChatItemView";
import { Composer } from "./Composer";

type ChatBlock = { kind: "item"; item: ChatItem } | { kind: "process"; id: string; items: ChatItem[] };

function isProcessItem(item: ChatItem) {
  return item.kind === "thought" || item.kind === "tool";
}

function groupChatItems(items: ChatItem[]): ChatBlock[] {
  const blocks: ChatBlock[] = [];
  for (const item of items) {
    const last = blocks[blocks.length - 1];
    if (isProcessItem(item) && last?.kind === "process") {
      last.items.push(item);
      continue;
    }
    if (isProcessItem(item)) {
      blocks.push({ kind: "process", id: item.id, items: [item] });
      continue;
    }
    blocks.push({ kind: "item", item });
  }
  return blocks;
}

function ProcessGroup({ items, sessionId }: { items: ChatItem[]; sessionId: string }) {
  if (items.length === 1) return <ChatItemView item={items[0]} sessionId={sessionId} />;
  const running = items.some(
    (item) => (item.kind === "tool" && item.status === "running") || (item.kind === "thought" && item.streaming),
  );
  const failed = items.filter((item) => item.kind === "tool" && item.status === "failed").length;
  return (
    <Collapsible
      icon={<ListTree size={13} />}
      title={running ? `进行中 · ${items.length} 步` : `过程 · ${items.length} 步`}
      extra={running ? <Indicator variant="loading" /> : failed > 0 ? <span className="muted">{failed} 失败</span> : undefined}
    >
      <div className="process-steps">
        {items.map((item) => (
          <ChatItemView key={item.id} item={item} sessionId={sessionId} />
        ))}
      </div>
    </Collapsible>
  );
}

export function Chat({ session, paneId }: { session: Session; paneId: string }) {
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
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [session.loaded, session.items.length > 0]);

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
              description={`在 ${projectName(sessionCwd(session))} 中开始新会话`}
            />
          </div>
        ) : (
          <div className="chat-items">
            {groupChatItems(session.items).map((block) =>
              block.kind === "process" ? (
                <ProcessGroup key={block.id} items={block.items} sessionId={session.id} />
              ) : (
                <ChatItemView key={block.item.id} item={block.item} sessionId={session.id} />
              ),
            )}
            {pending && (
              <div className="chat-pending">
                <Indicator variant="loading" />
                处理中…
              </div>
            )}
          </div>
        )}
      </div>
      <Composer paneId={paneId} session={session} onSend={submit} />
    </div>
  );
}
