import { uid } from "../agents";
import { isInteraction, type AgentEvent, type ChatItem } from "../types";

export function settle(items: ChatItem[]): ChatItem[] {
  return items.map((it) => {
    if ((it.kind === "assistant" || it.kind === "thought") && it.streaming) return { ...it, streaming: false };
    if (it.kind === "tool" && it.status === "running") return { ...it, status: "done" };
    if (isInteraction(it) && !it.decision) return { ...it, decision: "已结束" };
    return it;
  });
}

function append(items: ChatItem[], item: ChatItem): ChatItem[] {
  const last = items[items.length - 1];
  if (last && (last.kind === "assistant" || last.kind === "thought") && last.streaming) {
    return [...items.slice(0, -1), { ...last, streaming: false }, item];
  }
  return [...items, item];
}

export function applyEvent(items: ChatItem[], e: AgentEvent, live: boolean): ChatItem[] {
  const last = items[items.length - 1];
  switch (e.type) {
    case "userMessage": {
      if (live) return items;
      const same =
        last?.kind === "user" && (e.messageId ? last.messageId === e.messageId : !last.messageId);
      if (same && last.kind === "user") {
        const merged = {
          ...last,
          text: last.text + e.text,
          images: e.image ? [...last.images, e.image] : last.images,
          turnId: last.turnId ?? e.turnId ?? undefined,
        };
        return [...items.slice(0, -1), merged];
      }
      return append(items, {
        id: uid("u"),
        kind: "user",
        text: e.text,
        images: e.image ? [e.image] : [],
        messageId: e.messageId ?? undefined,
        turnId: e.turnId ?? undefined,
      });
    }
    case "generatedImage": {
      const id = `image:${e.id}`;
      if (items.some((it) => it.id === id)) return items;
      return append(items, e.src
        ? { id, kind: "generatedImage", src: e.src }
        : { id, kind: "notice", text: "无法读取生成的图片，请检查生成结果或原图文件。", error: true });
    }
    case "text":
    case "thought": {
      const kind = e.type === "text" ? "assistant" : "thought";
      if (last?.kind === kind) return [...items.slice(0, -1), { ...last, text: last.text + e.text }];
      return append(items, { id: uid("m"), kind, text: e.text, streaming: live });
    }
    case "tool": {
      const index = items.findIndex((it) => it.kind === "tool" && it.id === e.id);
      if (index < 0) {
        return append(items, {
          id: e.id,
          kind: "tool",
          tool: e.tool ?? "other",
          title: e.title ?? "工具调用",
          input: e.input ?? "",
          output: e.output ?? "",
          status: e.status ?? (live ? "running" : "done"),
        });
      }
      const prev = items[index] as Extract<ChatItem, { kind: "tool" }>;
      const next = [...items];
      next[index] = {
        ...prev,
        tool: e.tool && e.tool !== "other" ? e.tool : prev.tool,
        title: e.title ?? prev.title,
        input: e.input ?? prev.input,
        output: e.output ?? prev.output,
        status: e.status ?? prev.status,
      };
      return next;
    }
    case "plan": {
      let start = items.length - 1;
      while (start >= 0 && items[start].kind !== "user") start--;
      const index = items.findIndex((it, i) => i > start && it.kind === "plan");
      if (index >= 0) {
        const next = [...items];
        next[index] = { id: items[index].id, kind: "plan", entries: e.entries };
        return next;
      }
      return e.entries.length ? append(items, { id: uid("pl"), kind: "plan", entries: e.entries }) : items;
    }
    case "permission":
      return append(items, {
        id: e.requestId,
        kind: "permission",
        title: e.title,
        detail: e.detail,
        options: e.options,
      });
    case "question":
      return append(items, { id: e.requestId, kind: "question", questions: e.questions });
    case "planApproval":
      return append(items, { id: e.requestId, kind: "planApproval", title: e.title, content: e.content });
    case "permissionResolved":
      return items.map((it) =>
        isInteraction(it) && it.id === e.requestId && !it.decision ? { ...it, decision: "已结束" } : it,
      );
    default:
      return items;
  }
}
