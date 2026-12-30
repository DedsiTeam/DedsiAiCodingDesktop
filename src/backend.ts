import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { AgentEvent, AgentId, InteractionReply, McpServer, McpStatus, Project, Quota, SessionConfig, SlashCommand } from "./types";

export interface SessionSummary {
  id: string;
  title: string;
  updatedAt: number;
}

export interface OpenedSession {
  id: string;
  config: SessionConfig;
  history: AgentEvent[];
  commands: SlashCommand[];
}

export interface SessionEvent {
  agent: AgentId;
  sessionId: string;
  event: AgentEvent;
}

export interface ImageInput {
  mimeType: string;
  data: string;
}

export interface WorktreeInfo {
  trees: { path: string; branch: string }[];
  branches: string[];
  head: string;
}

export interface GitRepoRef {
  project: string;
  cwd: string;
}

export interface GitFile {
  path: string;
  origPath: string | null;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  status: string;
}

export interface GitCommit {
  hash: string;
  short: string;
  subject: string;
  author: string;
  time: number;
}

export interface GitRepoStatus {
  project: string;
  cwd: string;
  ok: boolean;
  error: string | null;
  branch: string;
  detached: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: number;
  branches: string[];
  files: GitFile[];
}

export const backend = {
  cliVersion: (agent: AgentId) => invoke<string | null>("cli_version", { agent }),
  cliUpdateAvailable: (agent: AgentId, current: string) =>
    invoke<string | null>("cli_update_available", { agent, current }),
  updateCli: (agent: AgentId) => invoke<void>("update_cli", { agent }),
  worktreeInfo: (project: string) => invoke<WorktreeInfo>("worktree_info", { project }),
  checkWorktree: (project: string, path: string) => invoke<void>("check_worktree", { project, path }),
  createWorktree: (project: string, branch: string, base: string | null) =>
    invoke<string>("create_worktree", { project, branch, base }),
  gitOverview: (repos: GitRepoRef[]) => invoke<GitRepoStatus[]>("git_overview", { repos }),
  gitDiff: (project: string, cwd: string, path: string, staged: boolean) =>
    invoke<string>("git_diff", { project, cwd, path, staged }),
  gitStage: (project: string, cwd: string, paths: string[]) =>
    invoke<GitRepoStatus>("git_stage", { project, cwd, paths }),
  gitUnstage: (project: string, cwd: string, paths: string[]) =>
    invoke<GitRepoStatus>("git_unstage", { project, cwd, paths }),
  gitCommit: (project: string, cwd: string, message: string) =>
    invoke<GitRepoStatus>("git_commit", { project, cwd, message }),
  gitCheckout: (project: string, cwd: string, branch: string) =>
    invoke<GitRepoStatus>("git_checkout", { project, cwd, branch }),
  gitPull: (project: string, cwd: string) => invoke<GitRepoStatus>("git_pull", { project, cwd }),
  gitPush: (project: string, cwd: string) => invoke<GitRepoStatus>("git_push", { project, cwd }),
  gitDiscard: (project: string, cwd: string, paths: string[], staged: boolean) =>
    invoke<GitRepoStatus>("git_discard", { project, cwd, paths, staged }),
  gitCreateBranch: (project: string, cwd: string, branch: string, base: string) =>
    invoke<GitRepoStatus>("git_create_branch", { project, cwd, branch, base }),
  gitDeleteBranch: (project: string, cwd: string, branch: string) =>
    invoke<GitRepoStatus>("git_delete_branch", { project, cwd, branch }),
  gitFetch: (project: string, cwd: string) => invoke<GitRepoStatus>("git_fetch", { project, cwd }),
  gitHistory: (project: string, cwd: string) => invoke<GitCommit[]>("git_history", { project, cwd }),
  gitCommitDiff: (project: string, cwd: string, hash: string) => invoke<string>("git_commit_diff", { project, cwd, hash }),
  gitFiles: (project: string, cwd: string) => invoke<string[]>("git_files", { project, cwd }),
  gitReadFile: (project: string, cwd: string, path: string) => invoke<string>("git_read_file", { project, cwd, path }),
  bootstrap: () =>
    invoke<{ workspace: unknown; projects: Project[]; available: AgentId[] }>("bootstrap"),
  saveWorkspace: (workspace: unknown) => invoke<void>("save_workspace", { workspace }),
  addProject: (path: string) => invoke<Project>("add_project", { path }),
  removeProject: (path: string) => invoke<void>("remove_project", { path }),
  previewImage: (cwd: string, path: string) => invoke<string | null>("preview_image", { cwd, path }),
  listProjectFiles: (cwd: string, query: string) => invoke<string[]>("list_project_files", { cwd, query }),
  defaults: (agent: AgentId) => invoke<SessionConfig>("agent_defaults", { agent }),
  listSessions: (agent: AgentId, cwd: string) => invoke<SessionSummary[]>("list_sessions", { agent, cwd }),
  createSession: (agent: AgentId, cwd: string, project: string) =>
    invoke<OpenedSession>("create_session", { agent, cwd, project }),
  loadSession: (agent: AgentId, id: string, cwd: string, project: string) =>
    invoke<OpenedSession>("load_session", { agent, id, cwd, project }),
  listMcp: () => invoke<McpServer[]>("list_mcp"),
  saveMcp: (servers: McpServer[]) => invoke<McpServer[]>("save_mcp", { servers }),
  mcpStatus: () => invoke<McpStatus[]>("mcp_status"),
  send: (agent: AgentId, id: string, text: string, images: ImageInput[]) =>
    invoke<string | null>("send_prompt", { agent, id, text, images }),
  revertTurn: (agent: AgentId, id: string, turn: string) =>
    invoke<void>("revert_turn", { agent, id, turn }),
  cancel: (agent: AgentId, id: string) => invoke<void>("cancel_prompt", { agent, id }),
  compact: (agent: AgentId, id: string) => invoke<void>("compact_session", { agent, id }),
  review: (agent: AgentId, id: string, instructions: string) => invoke<void>("review_session", { agent, id, instructions }),
  respond: (agent: AgentId, requestId: string, optionId: string) =>
    invoke<void>("respond_permission", { agent, requestId, optionId }),
  reply: (agent: AgentId, requestId: string, reply: InteractionReply) =>
    invoke<void>("respond_interaction", { agent, requestId, reply }),
  setModel: (agent: AgentId, id: string, model: string) =>
    invoke<SessionConfig>("set_model", { agent, id, model }),
  setMode: (agent: AgentId, id: string, mode: string) => invoke<SessionConfig>("set_mode", { agent, id, mode }),
  setEffort: (agent: AgentId, id: string, effort: string) =>
    invoke<SessionConfig>("set_effort", { agent, id, effort }),
  setPermission: (agent: AgentId, id: string, permission: string) =>
    invoke<SessionConfig>("set_permission", { agent, id, permission }),
  rename: (agent: AgentId, id: string, cwd: string, title: string) =>
    invoke<void>("rename_session", { agent, id, cwd, title }),
  remove: (agent: AgentId, id: string, cwd: string) => invoke<void>("delete_session", { agent, id, cwd }),
  quota: (agent: AgentId) => invoke<Quota>("agent_quota", { agent }),
  openLink: (url: string) => invoke<void>("open_link", { url }),
  openPath: (path: string) => invoke<void>("open_path", { path }),
  reveal: () => invoke<void>("reveal_main"),
  onEvent: (handler: (e: SessionEvent) => void) => listen<SessionEvent>("agent-event", (e) => handler(e.payload)),
  pickFolder: async () => {
    const picked = await open({ directory: true, multiple: false, title: "选择项目目录" });
    return typeof picked === "string" ? picked : null;
  },
};

export function toImageInput(dataUrl: string): ImageInput {
  const comma = dataUrl.indexOf(",");
  return { mimeType: dataUrl.slice(5, dataUrl.indexOf(";")), data: dataUrl.slice(comma + 1) };
}
