export type AgentId = "grok" | "agy" | "codex";

export type SessionStatus = "idle" | "running" | "waiting" | "done";

export interface Agent {
  id: AgentId;
  name: string;
}

export interface Project {
  path: string;
  name: string;
}

export interface Pair {
  name: string;
  value: string;
}

export interface McpServer {
  id: string;
  /** 交给 Agent 的名称，必须唯一。 */
  name: string;
  /** 界面显示名。 */
  title: string;
  builtin: boolean;
  enabled: boolean;
  /** 为空表示全部项目。 */
  projectPath: string | null;
  transport: "http" | "stdio";
  url: string | null;
  headers: Pair[];
  command: string | null;
  args: string[];
  env: Pair[];
}

export interface McpStatus {
  id: string;
  state: "connected" | "offline" | "error" | "idle";
  detail: string;
}

export interface Choice {
  id: string;
  name: string;
  description?: string;
}

export interface SessionConfig {
  model: string | null;
  models: Choice[];
  mode: string | null;
  modes: Choice[];
  effort: string | null;
  efforts: Choice[];
  permission: string | null;
  permissions: Choice[];
  modelEfforts: Record<string, Choice[]>;
}

export interface SlashCommand {
  name: string;
  description: string;
  hint?: string;
}

export interface PermissionOption {
  id: string;
  name: string;
  kind: string;
}

export interface PlanEntry {
  content: string;
  status: string;
}

export interface Question {
  question: string;
  options: { label: string; description: string }[];
  multiSelect: boolean;
}

export type InteractionReply =
  | { type: "answers"; answers: Record<string, string[]> }
  | { type: "plan"; approved: boolean; feedback?: string }
  | { type: "skip" };

export type ToolKind = "read" | "edit" | "run" | "search" | "other";

export type ChatItem =
  | { id: string; kind: "user"; text: string; images: string[]; messageId?: string; turnId?: string }
  | { id: string; kind: "generatedImage"; src: string }
  | { id: string; kind: "assistant"; text: string; streaming?: boolean }
  | { id: string; kind: "thought"; text: string; streaming?: boolean }
  | {
      id: string;
      kind: "tool";
      tool: ToolKind;
      title: string;
      input: string;
      output: string;
      status: "running" | "done" | "failed";
    }
  | { id: string; kind: "plan"; entries: PlanEntry[] }
  | {
      id: string;
      kind: "permission";
      title: string;
      detail: string;
      options: PermissionOption[];
      decision?: string;
    }
  | { id: string; kind: "question"; questions: Question[]; decision?: string }
  | { id: string; kind: "planApproval"; title: string; content: string; decision?: string }
  | { id: string; kind: "notice"; text: string; error?: boolean };

export const isInteraction = (
  it: ChatItem,
): it is Extract<ChatItem, { kind: "permission" | "question" | "planApproval" }> =>
  it.kind === "permission" || it.kind === "question" || it.kind === "planApproval";

export interface QueuedMessage {
  id: string;
  text: string;
  images: string[];
}

export interface Session {
  /** Stable key used by the UI. */
  id: string;
  /** Id assigned by the agent; null while the session is still a draft. */
  remoteId: string | null;
  agent: AgentId;
  projectPath: string;
  /** Directory passed to the agent. Defaults to projectPath when omitted. */
  cwd?: string;
  title: string;
  renamed?: boolean;
  status: SessionStatus;
  updatedAt: number;
  loaded: boolean;
  loading?: boolean;
  loadError?: string;
  config: SessionConfig;
  items: ChatItem[];
  commands: SlashCommand[];
  /** Runtime-only messages waiting for the current turn to finish. */
  queued: QueuedMessage[];
  activePrompt?: string;
  recalling?: boolean;
}

export interface QuotaWindow {
  label: string;
  usedPercent: number;
  resetsAt: number | null;
}

export interface QuotaGroup {
  name: string | null;
  description: string | null;
  windows: QuotaWindow[];
}

export interface Quota {
  agent: AgentId;
  installed: boolean;
  plan: string | null;
  account: string | null;
  expiresAt: number | null;
  groups: QuotaGroup[];
  note: string | null;
  error: string | null;
}

export type LayoutMode = "auto" | "one" | "two" | "scroll" | "three" | "four" | "grid";

export interface Prompt {
  id: string;
  title: string;
  text: string;
}

export interface Pane {
  id: string;
  agent: AgentId | null;
  projectPath: string | null;
  /** Kept so older saved panes still load. Panes now use projectPath directly. */
  worktreePath?: string | null;
  sessionId: string | null;
  sidebarOpen: boolean;
  sidebarWidth?: number;
  terminalHeight?: number;
  /** Hidden panes keep their place and session, which keeps running in the background. */
  hidden?: boolean;
}

export type AgentEvent =
  | { type: "userMessage"; text: string; image: string | null; messageId: string | null; turnId?: string | null }
  | { type: "generatedImage"; id: string; src: string | null }
  | { type: "text"; text: string }
  | { type: "thought"; text: string }
  | {
      type: "tool";
      id: string;
      tool: ToolKind | null;
      title: string | null;
      status: "running" | "done" | "failed" | null;
      input: string | null;
      output: string | null;
    }
  | { type: "plan"; entries: PlanEntry[] }
  | { type: "permission"; requestId: string; title: string; detail: string; options: PermissionOption[] }
  | { type: "question"; requestId: string; questions: Question[] }
  | { type: "planApproval"; requestId: string; title: string; content: string }
  | { type: "permissionResolved"; requestId: string }
  | { type: "title"; title: string }
  | { type: "config"; config: SessionConfig }
  | { type: "commands"; commands: SlashCommand[] }
  | { type: "turnEnd"; stopReason: string; error: string | null };
