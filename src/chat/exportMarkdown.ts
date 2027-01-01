import { AGENTS, sessionCwd } from "../agents";
import type { ChatItem, Session } from "../types";

const TOOL_STATUS_LABEL = {
  running: "进行中",
  done: "已完成",
  failed: "失败",
} as const;

function formatExportTime(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function fence(text: string): string {
  const matches = text.match(/`{3,}/g);
  const longest = matches ? Math.max(...matches.map((m) => m.length)) : 0;
  const ticks = "`".repeat(Math.max(3, longest + 1));
  return `${ticks}\n${text}\n${ticks}`;
}

function escapeSummary(text: string): string {
  return text.replace(/[<>&]/g, (ch) => (ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : "&amp;"));
}

function formatItem(item: ChatItem, agentName: string): string | null {
  switch (item.kind) {
    case "user": {
      const parts: string[] = [];
      if (item.text.trim()) parts.push(item.text.trim());
      if (item.images.length > 0) parts.push(`> [附件图片 × ${item.images.length}]`);
      if (parts.length === 0) return null;
      return `## 我\n\n${parts.join("\n\n")}`;
    }
    case "assistant": {
      if (!item.text.trim()) return null;
      return `## ${agentName}\n\n${item.text.trim()}`;
    }
    case "thought": {
      if (!item.text.trim()) return null;
      return `<details>\n<summary>思考过程</summary>\n\n${item.text.trim()}\n\n</details>`;
    }
    case "tool": {
      const status = TOOL_STATUS_LABEL[item.status];
      const blocks: string[] = [];
      if (item.input.trim()) blocks.push(`**输入**\n\n${fence(item.input.trim())}`);
      if (item.output.trim()) blocks.push(`**输出**\n\n${fence(item.output.trim())}`);
      if (blocks.length === 0) {
        return `> 工具调用：\`${item.title}\`（${status}）`;
      }
      return `<details>\n<summary>工具调用：${escapeSummary(item.title)}（${status}）</summary>\n\n${blocks.join("\n\n")}\n\n</details>`;
    }
    case "plan": {
      if (item.entries.length === 0) return null;
      const lines = item.entries.map((entry) => {
        const mark = entry.status === "completed" ? "x" : " ";
        const suffix = entry.status === "in_progress" ? "（进行中）" : "";
        return `- [${mark}] ${entry.content}${suffix}`;
      });
      return `### 执行计划\n\n${lines.join("\n")}`;
    }
    case "permission":
      return `> 权限确认：${item.title}${item.decision ? `（${item.decision}）` : ""}`;
    case "question":
      return `> 交互提问${item.decision ? `（${item.decision}）` : ""}`;
    case "planApproval":
      return `> 计划审批：${item.title}${item.decision ? `（${item.decision}）` : ""}`;
    case "generatedImage":
      return `> [生成的图片]`;
    case "notice":
      if (!item.text.trim()) return null;
      return `> ${item.error ? "错误" : "提示"}：${item.text.trim()}`;
  }
}

export function suggestedMarkdownFilename(session: Session): string {
  const raw = (session.title || AGENTS[session.agent].name || "chat").trim();
  const safe = raw.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").slice(0, 60).trim() || "chat";
  return `${safe}.md`;
}

export function sessionToMarkdown(session: Session): string {
  const agentName = AGENTS[session.agent].name;
  const title = session.title?.trim() || `${agentName} 会话`;
  const cwd = sessionCwd(session);
  const header = [
    `# ${title}`,
    "",
    `> **Agent**：${agentName}  `,
    `> **项目目录**：\`${cwd}\`  `,
    `> **导出时间**：${formatExportTime(new Date())}`,
    "",
    "---",
  ].join("\n");

  const body = session.items
    .map((item) => formatItem(item, agentName))
    .filter((block): block is string => Boolean(block))
    .join("\n\n");

  return body ? `${header}\n\n${body}\n` : `${header}\n`;
}
