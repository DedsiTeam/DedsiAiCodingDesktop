import { create } from "zustand";
import { AGENTS, sessionCwd, uid } from "./agents";
import { backend, toImageInput, type SessionEvent, type TodoItemRecord } from "./backend";
import { applyEvent, settle } from "./chat/transcript";
import { notifySession } from "./notify";
import {
  isInteraction,
  type AgentId,
  type ChatItem,
  type InteractionReply,
  type LayoutMode,
  type Pane,
  type Prompt,
  type Project,
  type Session,
  type SessionConfig,
} from "./types";

interface Workspace {
  layout: LayoutMode;
  panes: Pane[];
  prompts?: Prompt[];
}

export interface StandalonePaneInput {
  agent: AgentId;
  projectPath: string;
  worktreePath: string | null;
  sessionId: string | null;
  transferId?: string | null;
}

interface State {
  ready: boolean;
  error: string | null;
  available: AgentId[];
  defaults: Partial<Record<AgentId, SessionConfig>>;
  panes: Pane[];
  sessions: Record<string, Session>;
  projects: Project[];
  maximized: string | null;
  layout: LayoutMode;
  prompts: Prompt[];

  init: () => Promise<void>;
  initStandalonePane: (input: StandalonePaneInput) => Promise<void>;
  dockPane: (input: StandalonePaneInput) => Promise<void>;
  exportSessionSnapshot: (sessionId: string | null) => Session | null;
  addPrompt: (title: string, text: string) => void;
  updatePrompt: (id: string, title: string, text: string) => void;
  importPrompts: (items: { title?: string; text: string }[]) => { added: number; skipped: number };
  removePrompt: (id: string) => void;
  removePrompts: (ids: string[]) => void;
  movePrompt: (id: string, to: number) => void;
  setError: (error: string | null) => void;
  setLayout: (layout: LayoutMode) => void;
  addPane: () => void;
  closePane: (id: string) => void;
  hidePane: (id: string) => void;
  hidePanes: () => void;
  /** Shows the given hidden panes, or as many as fit when no ids are passed. At most 4 panes stay visible. */
  showPanes: (ids?: string[]) => void;
  updatePane: (id: string, patch: Partial<Pane>) => void;
  movePane: (id: string, toIndex: number) => void;
  toggleMaximize: (id: string) => void;

  bindPane: (paneId: string, agent: AgentId, projectPath: string, worktreePath?: string | null) => Promise<void>;
  createProject: (parentDir: string, name: string) => Promise<Project>;
  addProject: (path: string) => Promise<Project>;
  removeProject: (path: string) => Promise<void>;
  newSession: (paneId: string) => void;
  setDraftWorktree: (paneId: string, id: string, path: string | null) => Promise<void>;
  openSession: (paneId: string, sessionId: string) => void;
  focusSession: (sessionId: string) => void;
  loadSession: (id: string) => Promise<void>;
  renameSession: (id: string, title: string) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
  setModel: (id: string, model: string) => Promise<void>;
  setMode: (id: string, mode: string) => Promise<void>;
  setEffort: (id: string, effort: string) => Promise<void>;
  setPermission: (id: string, permission: string) => Promise<void>;

  send: (id: string, text: string, images: string[]) => Promise<void>;
  sendQueued: (id: string) => void;
  removeQueued: (sessionId: string, queuedId: string) => void;
  recall: (id: string, promptId: string) => boolean;
  stop: (id: string) => Promise<void>;
  noteSession: (id: string, text: string, error?: boolean) => void;
  runAgentAction: (id: string, action: "compact" | "review", argument?: string) => Promise<void>;
  decide: (id: string, requestId: string, optionId: string, label: string) => Promise<void>;
  reply: (id: string, requestId: string, reply: InteractionReply, label: string) => Promise<void>;
}

/** Unsent composer input kept while switching between sessions. */
export const composerDrafts = new Map<string, { text: string; images: string[]; todos?: TodoItemRecord[] }>();

const EMPTY_CONFIG: SessionConfig = {
  model: null,
  models: [],
  mode: null,
  modes: [],
  effort: null,
  efforts: [],
  permission: null,
  permissions: [],
  modelEfforts: {},
};

/** Effort levels of a model on a draft session, keeping the current level when possible. */
function draftEfforts(config: SessionConfig, model: string): Partial<SessionConfig> {
  const efforts = config.modelEfforts[model];
  if (!efforts) return {};
  const pick = (id: string | null) => efforts.find((e) => e.id === id)?.id;
  return { efforts, effort: pick(config.effort) ?? pick("medium") ?? efforts[0]?.id ?? null };
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const samePath = (a: string, b: string) =>
  a.startsWith("/") ? a === b :
  a.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase() === b.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

export const paneCwd = (pane: Pane) => pane.worktreePath || pane.projectPath || "";

const MAX_VISIBLE_PANES = 4;

const normalizeLayout = (value: unknown): LayoutMode =>
  value === "auto" ||
  value === "one" ||
  value === "two" ||
  value === "scroll" ||
  value === "three" ||
  value === "four" ||
  value === "grid"
    ? value
    : "auto";

function derivePromptTitle(text: string): string {
  const firstLine = text.split(/\r?\n/).find((part) => part.trim())?.trim() ?? text.trim();
  return firstLine.length > 24 ? `${firstLine.slice(0, 24)}…` : firstLine;
}

function normalizePrompts(value: unknown): Prompt[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as { id?: unknown; title?: unknown; text?: unknown };
    const text = typeof record.text === "string" ? record.text.trim() : "";
    if (!text) return [];
    const id = typeof record.id === "string" && record.id ? record.id : uid("prompt");
    const rawTitle = typeof record.title === "string" ? record.title.trim() : "";
    const title = rawTitle || derivePromptTitle(text);
    return [{ id, title, text }];
  });
}

function capVisiblePanes(panes: Pane[], prefer: Set<string> = new Set()): Pane[] {
  const visible = panes.filter((pane) => !pane.hidden);
  if (visible.length <= MAX_VISIBLE_PANES) return panes;
  const drop = new Set<string>();
  for (const pane of visible) {
    if (visible.length - drop.size <= MAX_VISIBLE_PANES) break;
    if (!prefer.has(pane.id)) drop.add(pane.id);
  }
  for (const pane of visible) {
    if (visible.length - drop.size <= MAX_VISIBLE_PANES) break;
    drop.add(pane.id);
  }
  return panes.map((pane) => (drop.has(pane.id) ? { ...pane, hidden: true } : pane));
}

export function sessionsFor(sessions: Record<string, Session>, agent: AgentId, projectPath: string, cwd = projectPath) {
  return Object.values(sessions)
    .filter((s) => s.agent === agent && s.projectPath === projectPath && samePath(sessionCwd(s), cwd))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

const STOP_NOTICE: Record<string, string> = {
  cancelled: "已停止",
  max_tokens: "已达到输出长度上限",
  max_turn_requests: "已达到本轮请求上限",
  refusal: "Agent 拒绝了这个请求",
};

export const useStore = create<State>((set, get) => {
  const patchSession = (id: string, fn: (s: Session) => Partial<Session>) =>
    set((st) => {
      const s = st.sessions[id];
      return s ? { sessions: { ...st.sessions, [id]: { ...s, ...fn(s) } } } : st;
    });

  const fail = (e: unknown) => set({ error: message(e) });
  /** Sessions whose prompt has not reached the agent yet. */
  const starting = new Set<string>();
  /** Drops config events that were emitted before the latest user change settled. */
  const configSeq = new Map<string, number>();
  const settleConfig = (id: string, config: SessionConfig) => {
    configSeq.set(id, received);
    patchSession(id, () => ({ config }));
  };

  const configure = async (
    id: string,
    key: "model" | "mode" | "effort" | "permission",
    value: string,
    apply: (agent: AgentId, remoteId: string, value: string) => Promise<SessionConfig>,
  ) => {
    const s = get().sessions[id];
    if (!s) return;
    patchSession(id, (c) => ({
      config: { ...c.config, [key]: value, ...(key === "model" && !s.remoteId ? draftEfforts(c.config, value) : {}) },
    }));
    if (!s.remoteId) return;
    try {
      settleConfig(id, await apply(s.agent, s.remoteId, value));
    } catch (e) {
      patchSession(id, () => ({ config: s.config }));
      fail(e);
    }
  };

  const draft = (agent: AgentId, projectPath: string, cwd = projectPath): Session => ({
    id: uid("draft"),
    remoteId: null,
    agent,
    projectPath,
    cwd,
    title: "新会话",
    status: "idle",
    updatedAt: Date.now(),
    loaded: true,
    config: get().defaults[agent] ?? EMPTY_CONFIG,
    items: [],
    commands: [],
    queued: [],
  });

  const addDraft = (agent: AgentId, projectPath: string, cwd = projectPath) => {
    const s = draft(agent, projectPath, cwd);
    set((st) => ({ sessions: { ...st.sessions, [s.id]: s } }));
    return s;
  };

  const ensureDefaults = async (agent: AgentId) => {
    if (get().defaults[agent]) return;
    const config = await backend.defaults(agent);
    set((st) => {
      const sessions = { ...st.sessions };
      for (const s of Object.values(sessions)) {
        if (s.agent === agent && !s.remoteId) sessions[s.id] = { ...s, config };
      }
      return { defaults: { ...st.defaults, [agent]: config }, sessions };
    });
  };

  const syncSessions = async (agent: AgentId, projectPath: string, listCwd = projectPath) => {
    const [, list] = await Promise.all([ensureDefaults(agent), backend.listSessions(agent, listCwd)]);
    set((st) => {
      const sessions = { ...st.sessions };
      const known = new Map(
        Object.values(sessions)
          .filter((s) => s.agent === agent && s.remoteId)
          .map((s) => [s.remoteId!, s]),
      );
      const seen = new Set<string>();
      for (const item of list) {
        seen.add(item.id);
        const prev = known.get(item.id);
        if (prev) {
          if (prev.status === "idle" && !prev.renamed) {
            sessions[prev.id] = { ...prev, title: item.title, updatedAt: Math.max(prev.updatedAt, item.updatedAt) };
          }
          continue;
        }
        const id = `${agent}:${item.id}`;
        sessions[id] = {
          id,
          remoteId: item.id,
          agent,
          projectPath,
          cwd: listCwd,
          title: item.title,
          status: "idle",
          updatedAt: item.updatedAt,
          loaded: false,
          config: st.defaults[agent] ?? EMPTY_CONFIG,
          items: [],
          commands: [],
          queued: [],
        };
      }
      for (const [remoteId, s] of known) {
        if (
          s.projectPath === projectPath &&
          samePath(sessionCwd(s), listCwd) &&
          !seen.has(remoteId) &&
          !s.loaded
        ) {
          delete sessions[s.id];
        }
      }
      return { sessions };
    });
  };

  let received = 0;
  const queuedOf = (s: Session) => s.queued ?? [];
  /** Sends the first queued message after the session is idle or done. */
  const flushQueued = (id: string) => {
    const s = get().sessions[id];
    if (!s || !s.loaded) return;
    if (s.status !== "idle" && s.status !== "done") return;
    const queue = queuedOf(s);
    if (!queue.length) return;
    const [next, ...rest] = queue;
    patchSession(id, () => ({ queued: rest }));
    void get().send(id, next.text, next.images);
  };

  // turnEnd can arrive before send_prompt returns its remote turn ID.
  const dispatched = new Map<string, { sent: Promise<string | null>; timer?: ReturnType<typeof setTimeout> }>();
  const clearDispatch = (prompt: string) => {
    clearTimeout(dispatched.get(prompt)?.timer);
    dispatched.delete(prompt);
  };
  const finishRecall = async (s: Session) => {
    const prompt = s.activePrompt!;
    const sent = dispatched.get(prompt)?.sent;
    clearDispatch(prompt);
    let warning: string | undefined;
    try {
      if (sent) {
        const turn = await sent;
        if (turn && s.remoteId) await backend.revertTurn(s.agent, s.remoteId, turn);
        else warning = "消息已放回输入框，当前 Agent 保留了对话记录";
      }
    } catch (e) {
      warning = "消息已放回输入框，撤回历史记录失败：" + message(e);
    }
    patchSession(s.id, (cur) => {
      if (cur.activePrompt !== prompt) return {};
      const index = cur.items.findIndex((it) => it.id === prompt);
      const items = warning || index < 0 ? settle(cur.items) : cur.items.slice(0, index);
      if (warning) items.push({ id: uid("n"), kind: "notice", text: warning });
      const title = !items.length && !cur.renamed ? "新会话" : cur.title;
      return { items, title, status: "idle", activePrompt: undefined, recalling: false };
    });
  };

  const handleEvents = (batch: (SessionEvent & { seq: number })[]) => {
    const flushIds: string[] = [];
    set((st) => {
      const sessions = { ...st.sessions };
      const byRemote = new Map<string, string>();
      for (const s of Object.values(sessions)) if (s.remoteId) byRemote.set(`${s.agent}:${s.remoteId}`, s.id);

      for (const { agent, sessionId, event, seq } of batch) {
        const id = byRemote.get(`${agent}:${sessionId}`);
        if (!id) continue;
        const s = sessions[id];
        switch (event.type) {
          case "title":
            if (!s.renamed) sessions[id] = { ...s, title: event.title };
            break;
          case "config":
            if (!starting.has(id) && seq > (configSeq.get(id) ?? 0)) sessions[id] = { ...s, config: event.config };
            break;
          case "commands":
            sessions[id] = { ...s, commands: event.commands };
            break;
          case "turnEnd": {
            if (s.recalling && s.activePrompt) {
              sessions[id] = { ...s, items: settle(s.items), status: "running" };
              if (dispatched.has(s.activePrompt)) void finishRecall(s);
              break;
            }
            if (s.activePrompt) clearDispatch(s.activePrompt);
            const items = settle(s.items);
            const notice = event.error ?? STOP_NOTICE[event.stopReason];
            if (notice) items.push({ id: uid("n"), kind: "notice", text: notice, error: !!event.error });
            const visible = st.panes.some((p) => p.sessionId === id && !p.hidden);
            const next = { ...s, items, activePrompt: undefined, status: visible ? "idle" : "done", updatedAt: Date.now() } as Session;
            sessions[id] = next;
            if (s.status === "running" || s.status === "waiting") {
              const kind = event.error ? "failed" : event.stopReason === "cancelled" ? "stopped" : "done";
              queueMicrotask(() => void notifySession(next, kind));
            }
            if (!event.error && queuedOf(s).length) flushIds.push(id);
            break;
          }
          default: {
            const items = applyEvent(s.items, event, true);
            const waiting = items.some((it) => isInteraction(it) && !it.decision);
            const busy = s.status === "running" || s.status === "waiting";
            const next = { ...s, items, status: waiting ? "waiting" : busy ? "running" : s.status } as Session;
            sessions[id] = next;
            if (next.status === "waiting" && s.status !== "waiting") queueMicrotask(() => void notifySession(next, "waiting"));
          }
        }
      }
      return { sessions };
    });
    for (const id of flushIds) flushQueued(id);
  };

  /** Remote ids of panes that are still being restored. */
  const restoring = new Map<string, string | null>();

  const resolve = (id: string, requestId: string, label: string) => {
    const s = get().sessions[id];
    if (!s) return undefined;
    patchSession(id, (c) => {
      const items = c.items.map((it) => (isInteraction(it) && it.id === requestId ? { ...it, decision: label } : it));
      const waiting = items.some((it) => isInteraction(it) && !it.decision);
      return { items, status: waiting ? "waiting" : "running" };
    });
    return s;
  };

  const notice = (id: string, text: string) =>
    patchSession(id, (s) => ({
      status: "idle",
      items: [...settle(s.items), { id: uid("n"), kind: "notice", text, error: true } as ChatItem],
    }));

  let flushPendingEvents = () => {};
  const handoffCutoff = new Map<string, number>();

  const attachEventStream = async () => {
    let queue: (SessionEvent & { seq: number })[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
      }
      if (!queue.length) return;
      const batch = queue;
      queue = [];
      handleEvents(batch);
    };
    flushPendingEvents = flush;
    await backend.onEvent((e) => {
      if (typeof e.seq === "number") {
        const cutoff = handoffCutoff.get(`${e.agent}:${e.sessionId}`);
        if (cutoff !== undefined && e.seq <= cutoff) return;
      }
      queue.push({ ...e, seq: ++received });
      timer ??= setTimeout(flush, 30);
    });
  };

  const applyHandoff = async (p: Pane, transferId: string | null | undefined): Promise<boolean> => {
    if (!transferId || !p.agent || !p.projectPath) return false;
    const handoff = await backend.takeSessionHandoff(transferId);
    if (!handoff?.snapshot?.remoteId) return false;
    const cwd = paneCwd(p);
    const snap: Session = {
      ...handoff.snapshot,
      projectPath: p.projectPath,
      cwd,
      loaded: true,
      loading: false,
    };
    handoffCutoff.set(`${snap.agent}:${snap.remoteId}`, handoff.lastSeq);
    restoring.delete(p.id);
    set((st) => ({
      sessions: { ...st.sessions, [snap.id]: snap },
      panes: st.panes.map((pane) => (pane.id === p.id ? { ...pane, sessionId: snap.id } : pane)),
    }));
    if (handoff.buffered.length > 0) {
      handleEvents(handoff.buffered.map((e) => ({ ...e, seq: ++received })));
    }
    void syncSessions(p.agent, p.projectPath, cwd).catch(() => {});
    return true;
  };

  const restorePane = async (p: Pane) => {
    if (!p.agent || !p.projectPath) return;
    try {
      const cwd = paneCwd(p);
      if (p.worktreePath) await backend.checkWorktree(p.projectPath, cwd);
      await syncSessions(p.agent, p.projectPath, cwd);
      const list = sessionsFor(get().sessions, p.agent, p.projectPath, cwd);
      const target =
        list.find((s) => s.remoteId && s.remoteId === p.sessionId) ??
        list[0] ??
        addDraft(p.agent, p.projectPath, cwd);
      get().openSession(p.id, target.id);
    } catch (e) {
      if (p.worktreePath) {
        get().updatePane(p.id, { agent: null });
        fail(e);
        return;
      }
      const pane = get().panes.find((x) => x.id === p.id);
      const s = addDraft(p.agent, p.projectPath, paneCwd(pane ?? p) || p.projectPath);
      get().updatePane(p.id, { sessionId: s.id });
      notice(s.id, message(e));
    } finally {
      restoring.delete(p.id);
    }
  };

  return {
    ready: false,
    error: null,
    available: [],
    defaults: {},
    panes: [],
    sessions: {},
    projects: [],
    maximized: null,
    layout: "auto",
    prompts: [],

    init: async () => {
      try {
        await attachEventStream();
        await backend.onDockPane((payload) => {
          void get().dockPane(payload);
        });

        const boot = await backend.bootstrap();
        const ws = (boot.workspace ?? {}) as Partial<Workspace>;
        const panes = (ws.panes ?? []).filter((p) => !p.agent || boot.available.includes(p.agent));
        for (const p of panes) if (p.agent && p.projectPath) restoring.set(p.id, p.sessionId);
        set({
          ready: true,
          available: boot.available,
          projects: boot.projects,
          layout: normalizeLayout(ws.layout),
          prompts: normalizePrompts(ws.prompts),
          panes: capVisiblePanes(panes.map((p) => ({
            ...p,
            sessionId: null,
            sidebarOpen: false,
          }))),
        });

        let saveTimer: ReturnType<typeof setTimeout> | undefined;
        let lastSaved = "";
        useStore.subscribe((st, prev) => {
          if (st.panes === prev.panes && st.layout === prev.layout && st.sessions === prev.sessions && st.prompts === prev.prompts) return;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            const cur = get();
            const workspace: Workspace = {
              layout: cur.layout,
              prompts: cur.prompts,
              panes: cur.panes.map((p) => ({
                ...p,
                sessionId: restoring.has(p.id)
                  ? (restoring.get(p.id) ?? null)
                  : (p.sessionId && cur.sessions[p.sessionId]?.remoteId) || null,
              })),
            };
            const json = JSON.stringify(workspace);
            if (json === lastSaved) return;
            lastSaved = json;
            backend.saveWorkspace(workspace).catch(fail);
          }, 400);
        });
        for (const p of panes) {
          await restorePane(p);
        }
      } catch (e) {
        set({ ready: true, error: message(e) });
      }
    },

    initStandalonePane: async (input) => {
      try {
        await attachEventStream();
        const boot = await backend.bootstrap();
        const ws = (boot.workspace ?? {}) as Partial<Workspace>;
        const paneId = uid("p");
        const canUseAgent = boot.available.includes(input.agent);
        const targetPane: Pane = {
          id: paneId,
          agent: canUseAgent ? input.agent : null,
          projectPath: canUseAgent ? input.projectPath : null,
          worktreePath: canUseAgent ? input.worktreePath : null,
          sessionId: canUseAgent ? input.sessionId : null,
          sidebarOpen: false,
        };
        set({
          ready: true,
          available: boot.available,
          projects: boot.projects,
          layout: "one",
          maximized: paneId,
          prompts: normalizePrompts(ws.prompts),
          panes: [{ ...targetPane, sessionId: null }],
        });
        if (!canUseAgent) {
          set({ error: `${AGENTS[input.agent].name} CLI 未安装，无法打开该面板` });
          return;
        }
        if (!(await applyHandoff(targetPane, input.transferId))) {
          await restorePane(targetPane);
        }
      } catch (e) {
        set({ ready: true, error: message(e) });
      }
    },

    exportSessionSnapshot: (sessionId) => {
      if (!sessionId) return null;
      flushPendingEvents();
      const s = get().sessions[sessionId];
      if (!s || !s.loaded || !s.remoteId) return null;
      return { ...s, loading: false };
    },

    dockPane: async (input) => {
      if (!get().available.includes(input.agent)) {
        set({ error: `${AGENTS[input.agent].name} CLI 未安装，无法还原该面板` });
        return;
      }
      const norm = (value: string | null | undefined) =>
        (value ?? "").replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
      const targetProject = norm(input.projectPath);
      const targetWorktree = norm(input.worktreePath);
      const existing = get().panes.find(
        (p) =>
          p.agent === input.agent &&
          norm(p.projectPath) === targetProject &&
          norm(p.worktreePath) === targetWorktree,
      );
      if (existing) {
        if (existing.hidden) get().showPanes([existing.id]);
        set((st) => ({ maximized: st.maximized && st.maximized !== existing.id ? null : st.maximized }));
        const target = { ...existing, sessionId: input.sessionId ?? existing.sessionId };
        if (!(await applyHandoff(target, input.transferId))) {
          await restorePane(target);
        }
        return;
      }

      const paneId = uid("p");
      const newPane: Pane = {
        id: paneId,
        agent: input.agent,
        projectPath: input.projectPath,
        worktreePath: input.worktreePath,
        sessionId: input.sessionId,
        sidebarOpen: false,
        hidden: false,
      };
      restoring.set(paneId, input.sessionId);
      set((st) => {
        const nextPanes = capVisiblePanes([...st.panes, { ...newPane, sessionId: null }], new Set([paneId]));
        return {
          panes: nextPanes,
          maximized: nextPanes.filter((p) => !p.hidden).length === 1 ? paneId : null,
        };
      });
      if (!(await applyHandoff(newPane, input.transferId))) {
        await restorePane(newPane);
      }
    },

    setError: (error) => set({ error }),
    setLayout: (layout) => set({ layout, maximized: null }),

    addPrompt: (title, text) => {
      const nextText = text.trim();
      if (!nextText) return;
      const nextTitle = title.trim() || derivePromptTitle(nextText);
      set((st) => ({ prompts: [...st.prompts, { id: uid("prompt"), title: nextTitle, text: nextText }] }));
    },

    updatePrompt: (id, title, text) => {
      const nextText = text.trim();
      if (!nextText) return;
      const nextTitle = title.trim() || derivePromptTitle(nextText);
      set((st) => ({
        prompts: st.prompts.map((prompt) => (prompt.id === id ? { ...prompt, title: nextTitle, text: nextText } : prompt)),
      }));
    },

    importPrompts: (items) => {
      const existing = get().prompts;
      const seen = new Set(existing.map((p) => `${p.title}\u0000${p.text}`));
      const toAdd: Prompt[] = [];
      let skipped = 0;
      for (const item of items) {
        const nextText = item.text.trim();
        if (!nextText) continue;
        const nextTitle = (item.title ?? "").trim() || derivePromptTitle(nextText);
        const key = `${nextTitle}\u0000${nextText}`;
        if (seen.has(key)) {
          skipped += 1;
          continue;
        }
        seen.add(key);
        toAdd.push({ id: uid("prompt"), title: nextTitle, text: nextText });
      }
      if (toAdd.length > 0) {
        set((st) => ({ prompts: [...st.prompts, ...toAdd] }));
      }
      return { added: toAdd.length, skipped };
    },

    removePrompt: (id) => set((st) => ({ prompts: st.prompts.filter((prompt) => prompt.id !== id) })),

    removePrompts: (ids) => {
      const target = new Set(ids);
      set((st) => ({ prompts: st.prompts.filter((prompt) => !target.has(prompt.id)) }));
    },

    movePrompt: (id, to) =>
      set((st) => {
        const from = st.prompts.findIndex((prompt) => prompt.id === id);
        if (from < 0 || from === to || to < 0 || to >= st.prompts.length) return st;
        const prompts = [...st.prompts];
        const [item] = prompts.splice(from, 1);
        prompts.splice(to, 0, item);
        return { prompts };
      }),

    addPane: () =>
      set((st) => {
        const visible = st.panes.filter((pane) => !pane.hidden);
        const panes = visible.length >= MAX_VISIBLE_PANES
          ? st.panes.map((pane) => (pane.id === visible[0].id ? { ...pane, hidden: true } : pane))
          : st.panes;
        return {
          panes: [
            ...panes,
            {
              id: uid("p"),
              agent: null,
              projectPath: null,
              sessionId: null,
              sidebarOpen: false,
            },
          ],
          maximized: null,
        };
      }),

    closePane: (id) =>
      set((st) => ({
        panes: st.panes.filter((p) => p.id !== id),
        maximized: st.maximized === id ? null : st.maximized,
      })),

    hidePane: (id) =>
      set((st) => ({
        panes: st.panes.map((p) => (p.id === id ? { ...p, hidden: true } : p)),
        maximized: st.maximized === id ? null : st.maximized,
      })),

    hidePanes: () =>
      set((st) => ({
        panes: st.panes.map((pane) => (pane.hidden ? pane : { ...pane, hidden: true })),
        maximized: null,
      })),

    showPanes: (ids) => {
      const before = get().panes;
      let panes = before;
      if (ids) {
        const want = new Set(ids);
        panes = before.map((pane) => (want.has(pane.id) && pane.hidden ? { ...pane, hidden: false } : pane));
        panes = capVisiblePanes(panes, want);
      } else {
        let slots = MAX_VISIBLE_PANES - panes.filter((pane) => !pane.hidden).length;
        panes = panes.map((pane) => {
          if (!pane.hidden || slots <= 0) return pane;
          slots -= 1;
          return { ...pane, hidden: false };
        });
      }
      const targets = panes.filter((pane) => !pane.hidden && before.some((prev) => prev.id === pane.id && prev.hidden));
      if (!targets.length) return;
      set({ panes, maximized: null });
      for (const pane of targets) {
        if (pane.sessionId && get().sessions[pane.sessionId]?.status === "done") {
          patchSession(pane.sessionId, () => ({ status: "idle" }));
        }
      }
    },

    updatePane: (id, patch) =>
      set((st) => ({ panes: st.panes.map((p) => (p.id === id ? { ...p, ...patch } : p)) })),

    movePane: (id, toIndex) =>
      set((st) => {
        const from = st.panes.findIndex((p) => p.id === id);
        if (from < 0 || from === toIndex) return st;
        const panes = [...st.panes];
        const [moved] = panes.splice(from, 1);
        panes.splice(toIndex, 0, moved);
        return { panes };
      }),

    toggleMaximize: (id) => set((st) => ({ maximized: st.maximized === id ? null : id })),

    bindPane: async (paneId, agent, projectPath, worktreePath = null) => {
      const norm = (value: string) => value.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
      const targetNorm = norm(projectPath);
      const sameProject = get().panes.filter(
        (p) => p.id !== paneId && p.agent && p.projectPath && norm(p.projectPath) === targetNorm,
      );
      if (sameProject.some((p) => p.agent === agent)) {
        throw new Error(`该项目已打开 ${AGENTS[agent].name} 面板，一个项目配合同一个 AI 仅支持打开一个面板`);
      }
      if (sameProject.length > 0 && !worktreePath) {
        throw new Error("该项目已有其他 AI 面板，新增面板必须使用独立分支 Worktree");
      }
      if (worktreePath && sameProject.some((p) => p.worktreePath && norm(p.worktreePath) === norm(worktreePath))) {
        throw new Error("该 Worktree 已在其他面板使用，请选择或新建其他分支工作树");
      }
      const cwd = worktreePath || projectPath;
      if (worktreePath) await backend.checkWorktree(projectPath, cwd);
      await get().addProject(projectPath);
      await syncSessions(agent, projectPath, cwd);
      const target =
        sessionsFor(get().sessions, agent, projectPath, cwd)[0] ?? addDraft(agent, projectPath, cwd);
      get().updatePane(paneId, { agent, projectPath, worktreePath });
      get().openSession(paneId, target.id);
    },

    createProject: async (parentDir, name) => {
      const project = await backend.createProject(parentDir, name);
      set((st) => ({ projects: [project, ...st.projects.filter((p) => p.path !== project.path)] }));
      return project;
    },

    addProject: async (path) => {
      const project = await backend.addProject(path);
      set((st) => ({ projects: [project, ...st.projects.filter((p) => p.path !== project.path)] }));
      return project;
    },

    removeProject: async (path) => {
      await backend.removeProject(path);
      const same = (value: string | null) =>
        !!value && value.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase() === path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
      set((st) => ({
        projects: st.projects.filter((p) => !same(p.path)),
        panes: st.panes.map((p) =>
          same(p.projectPath)
            ? { ...p, agent: null, projectPath: null, sessionId: null, worktreePath: null, hidden: false }
            : p,
        ),
      }));
    },

    setDraftWorktree: async (paneId, id, path) => {
      const currentDraft = () => {
        const { sessions, panes } = get();
        const s = sessions[id];
        if (!s || s.remoteId || s.status !== "idle" || !panes.some((p) => p.id === paneId && p.sessionId === id)) {
          throw new Error("会话已开始或已切换，无法更改工作目录");
        }
        return s;
      };
      const source = currentDraft();
      const cwd = path || source.projectPath;
      if (samePath(sessionCwd(source), cwd)) return;
      if (path) await backend.checkWorktree(source.projectPath, path);
      await syncSessions(source.agent, source.projectPath, cwd);
      const draft = currentDraft();
      const shared = get().panes.some((p) => p.id !== paneId && p.sessionId === id);
      const nextId = shared ? uid("draft") : id;
      const content = composerDrafts.get(id);
      if (shared && content) composerDrafts.set(nextId, content);
      set((st) => ({
        sessions: { ...st.sessions, [nextId]: { ...draft, id: nextId, cwd } },
        panes: st.panes.map((p) => p.id === paneId ? { ...p, sessionId: nextId, worktreePath: path } : p),
      }));
    },

    newSession: (paneId) => {
      const pane = get().panes.find((p) => p.id === paneId);
      if (!pane?.agent || !pane.projectPath) return;
      const cwd = paneCwd(pane);
      const existing = sessionsFor(get().sessions, pane.agent, pane.projectPath, cwd).find(
        (s) => !s.remoteId && !s.items.length,
      );
      const s = existing ?? addDraft(pane.agent, pane.projectPath, cwd);
      get().updatePane(paneId, { sessionId: s.id });
    },

    openSession: (paneId, sessionId) => {
      const prevId = get().panes.find((p) => p.id === paneId)?.sessionId;
      get().updatePane(paneId, { sessionId });
      const prev = prevId ? get().sessions[prevId] : undefined;
      if (
        prev &&
        prev.id !== sessionId &&
        !prev.remoteId &&
        !prev.renamed &&
        !prev.items.length &&
        !composerDrafts.has(prev.id) &&
        !get().panes.some((p) => p.sessionId === prev.id)
      ) {
        set((st) => {
          const sessions = { ...st.sessions };
          delete sessions[prev.id];
          return { sessions };
        });
      }
      const s = get().sessions[sessionId];
      if (s?.status === "done") patchSession(sessionId, () => ({ status: "idle" }));
      if (s && !s.loaded) void get().loadSession(sessionId);
    },

    focusSession: (sessionId) => {
      const { sessions, panes } = get();
      const s = sessions[sessionId];
      if (!s) return;
      // Prefer a visible pane so a hidden one is only brought back when needed.
      const ordered = [...panes.filter((p) => !p.hidden), ...panes.filter((p) => p.hidden)];
      let pane =
        ordered.find((p) => p.sessionId === sessionId) ??
        ordered.find((p) => p.agent === s.agent && p.projectPath === s.projectPath && samePath(paneCwd(p), sessionCwd(s)));
      if (!pane) {
        get().addPane();
        pane = get().panes[get().panes.length - 1];
        get().updatePane(pane.id, {
          agent: s.agent,
          projectPath: s.projectPath,
          worktreePath: samePath(sessionCwd(s), s.projectPath) ? null : sessionCwd(s),
        });
      }
      set({ maximized: null });
      if (pane.hidden) get().showPanes([pane.id]);
      get().openSession(pane.id, sessionId);
    },

    loadSession: async (id) => {
      const s = get().sessions[id];
      if (!s?.remoteId || s.loaded || s.loading) return;
      patchSession(id, () => ({ loading: true, loadError: undefined }));
      try {
        const opened = await backend.loadSession(s.agent, s.remoteId, sessionCwd(s), s.projectPath);
        const items = settle(opened.history.reduce<ChatItem[]>((acc, e) => applyEvent(acc, e, false), []));
        patchSession(id, () => ({
          items,
          config: opened.config,
          commands: opened.commands ?? [],
          loaded: true,
          loading: false,
        }));
      } catch (e) {
        patchSession(id, () => ({ loading: false, loadError: message(e) }));
      }
    },

    renameSession: async (id, title) => {
      const clean = title.trim();
      const s = get().sessions[id];
      if (!clean || !s) return;
      patchSession(id, () => ({ title: clean, renamed: true }));
      if (!s.remoteId) return;
      try {
        await backend.rename(s.agent, s.remoteId, sessionCwd(s), clean);
      } catch (e) {
        patchSession(id, () => ({ title: s.title, renamed: s.renamed }));
        fail(e);
      }
    },

    deleteSession: async (id) => {
      const s = get().sessions[id];
      if (!s) return;
      try {
        if (s.remoteId) await backend.remove(s.agent, s.remoteId, sessionCwd(s));
      } catch (e) {
        fail(e);
        return;
      }
      if (s.activePrompt) clearDispatch(s.activePrompt);
      composerDrafts.delete(id);
      set((st) => {
        const sessions = { ...st.sessions };
        delete sessions[id];
        const panes = st.panes.map((p) => {
          if (p.sessionId !== id) return p;
          let next = sessionsFor(sessions, s.agent, s.projectPath, paneCwd(p))[0];
          if (!next) {
            next = draft(s.agent, s.projectPath, paneCwd(p) || s.projectPath);
            sessions[next.id] = next;
          }
          if (next.status === "done") sessions[next.id] = { ...next, status: "idle" };
          return { ...p, sessionId: next.id };
        });
        return { sessions, panes };
      });
      for (const p of get().panes) {
        const cur = p.sessionId && get().sessions[p.sessionId];
        if (cur && !cur.loaded) void get().loadSession(cur.id);
      }
    },

    setModel: (id, model) => configure(id, "model", model, backend.setModel),
    setMode: (id, mode) => configure(id, "mode", mode, backend.setMode),
    setEffort: (id, effort) => configure(id, "effort", effort, backend.setEffort),
    setPermission: (id, permission) => configure(id, "permission", permission, backend.setPermission),

    send: async (id, text, images) => {
      const s = get().sessions[id];
      if (!s || !s.loaded) return;
      if (s.status === "running" || s.status === "waiting") {
        if (!text && !images.length) return;
        patchSession(id, (cur) => ({
          queued: [...queuedOf(cur), { id: uid("q"), text, images }],
        }));
        return;
      }
      const prompt = uid("u");
      patchSession(id, (cur) => ({
        activePrompt: prompt,
        status: "running",
        updatedAt: Date.now(),
        title: (cur.remoteId && cur.title !== "新会话") || cur.renamed ? cur.title : (text || "图片").slice(0, 24),
        items: [...cur.items, { id: prompt, kind: "user", text, images }],
      }));
      starting.add(id);
      let aborted = false;
      try {
        let remoteId = s.remoteId;
        if (!remoteId) {
          const opened = await backend.createSession(s.agent, sessionCwd(s), s.projectPath);
          remoteId = opened.id;
          if (!get().sessions[id]) {
            await backend.remove(s.agent, remoteId, sessionCwd(s));
            return;
          }
          let config = opened.config;
          patchSession(id, () => ({ remoteId, commands: opened.commands ?? [] }));
          const wanted = s.config;
          if (wanted.model && wanted.model !== config.model) {
            config = await backend.setModel(s.agent, remoteId, wanted.model);
          }
          if (wanted.effort && wanted.effort !== config.effort && config.efforts.some((e) => e.id === wanted.effort)) {
            config = await backend.setEffort(s.agent, remoteId, wanted.effort);
          }
          if (wanted.permission && wanted.permission !== config.permission) {
            config = await backend.setPermission(s.agent, remoteId, wanted.permission);
          }
          if (wanted.mode && wanted.mode !== config.mode) {
            config = await backend.setMode(s.agent, remoteId, wanted.mode);
          }
          settleConfig(id, config);
          if (s.renamed) await backend.rename(s.agent, remoteId, sessionCwd(s), s.title);
        }
        const current = get().sessions[id];
        if (current?.recalling && current.activePrompt === prompt) {
          await finishRecall(current);
          return;
        }
        if (current?.status !== "running" || current.activePrompt !== prompt) {
          aborted = true;
          return;
        }
        starting.delete(id);
        const sent = backend.send(s.agent, remoteId, text, images.map(toImageInput));
        dispatched.set(prompt, { sent });
        const turnId = await sent;
        if (turnId) {
          patchSession(id, (cur) => ({
            items: cur.items.map((it) => (it.id === prompt && it.kind === "user" ? { ...it, turnId } : it)),
          }));
        }
      } catch (e) {
        clearDispatch(prompt);
        const current = get().sessions[id];
        if (current?.activePrompt !== prompt) return;
        if (current.recalling) await finishRecall(current);
        else {
          patchSession(id, () => ({ activePrompt: undefined }));
          notice(id, message(e));
        }
      } finally {
        starting.delete(id);
        // Stop before the prompt reached the agent leaves the session idle; flush the queue then.
        // send failures keep the remaining queue and must not auto-send.
        if (aborted) flushQueued(id);
      }
    },

    sendQueued: (id) => flushQueued(id),

    removeQueued: (sessionId, queuedId) => {
      patchSession(sessionId, (s) => ({ queued: queuedOf(s).filter((q) => q.id !== queuedId) }));
    },

    noteSession: (id, text, error) => {
      patchSession(id, (s) => ({
        items: [...settle(s.items), { id: uid("n"), kind: "notice", text, error: !!error }],
      }));
    },

    runAgentAction: async (id, action, argument = "") => {
      const s = get().sessions[id];
      if (!s || !s.loaded) return;
      if (s.status === "running" || s.status === "waiting") {
        get().noteSession(id, "回复结束后再执行这个命令", true);
        return;
      }
      patchSession(id, () => ({ status: "running", updatedAt: Date.now() }));
      starting.add(id);
      try {
        let remoteId = s.remoteId;
        if (!remoteId) {
          const opened = await backend.createSession(s.agent, sessionCwd(s), s.projectPath);
          remoteId = opened.id;
          if (!get().sessions[id]) {
            await backend.remove(s.agent, remoteId, sessionCwd(s));
            return;
          }
          patchSession(id, () => ({ remoteId, commands: opened.commands ?? [] }));
        }
        if (get().sessions[id]?.status !== "running") return;
        starting.delete(id);
        if (action === "compact") await backend.compact(s.agent, remoteId);
        else await backend.review(s.agent, remoteId, argument);
      } catch (e) {
        notice(id, message(e));
      } finally {
        starting.delete(id);
      }
    },

    recall: (id, prompt) => {
      const s = get().sessions[id];
      if (!s || s.recalling) return false;
      if (s.activePrompt === prompt) {
        patchSession(id, () => ({ recalling: true }));
        // During session creation send() will skip dispatch altogether.
        const request = dispatched.get(prompt);
        const remoteId = s.remoteId;
        if (!request || !remoteId) return true;
        const cancelFailed = (e: unknown) => {
          if (!dispatched.has(prompt)) return;
          patchSession(id, () => ({ recalling: false }));
          fail(e);
        };
        void request.sent.then(() => {
          if (!dispatched.has(prompt)) return;
          request.timer = setTimeout(() => cancelFailed("尚未收到停止确认，请检查当前任务"), 15000);
          void backend.cancel(s.agent, remoteId).catch((e) => {
            clearTimeout(request.timer);
            cancelFailed(e);
          });
        }, () => { /* send() handles dispatch failures */ });
        return true;
      }
      if ((s.status !== "idle" && s.status !== "done") || s.activePrompt) return false;
      let lastUserIndex = -1;
      for (let i = s.items.length - 1; i >= 0; i--) {
        if (s.items[i].kind === "user") {
          lastUserIndex = i;
          break;
        }
      }
      if (lastUserIndex < 0) return false;
      const target = s.items[lastUserIndex];
      if (target.kind !== "user" || target.id !== prompt) return false;

      patchSession(id, () => ({ recalling: true }));
      void (async () => {
        let warning: string | undefined;
        try {
          if (s.remoteId) {
            if (target.turnId) await backend.revertTurn(s.agent, s.remoteId, target.turnId);
            else warning = "消息已放回输入框，当前 Agent 保留了对话记录";
          }
        } catch (e) {
          warning = "消息已放回输入框，撤回历史记录失败：" + message(e);
        }
        patchSession(id, (cur) => {
          const index = cur.items.findIndex((it) => it.id === prompt);
          const items = warning || index < 0 ? settle(cur.items) : cur.items.slice(0, index);
          if (warning) {
            const tail = items[items.length - 1];
            if (!(tail?.kind === "notice" && tail.text === warning)) {
              items.push({ id: uid("n"), kind: "notice", text: warning });
            }
          }
          const title = !items.length && !cur.renamed ? "新会话" : cur.title;
          return { items, title, status: "idle", recalling: false };
        });
      })();
      return true;
    },

    stop: async (id) => {
      const s = get().sessions[id];
      if (!s || s.recalling) return;
      if (!s.remoteId || starting.has(id)) {
        patchSession(id, (c) => ({
          status: "idle", activePrompt: undefined,
          items: [...c.items, { id: uid("n"), kind: "notice", text: "已停止" }],
        }));
        if (!starting.has(id)) flushQueued(id);
        return;
      }
      await backend.cancel(s.agent, s.remoteId).catch(fail);
    },

    decide: async (id, requestId, optionId, label) => {
      const s = resolve(id, requestId, label);
      if (s) await backend.respond(s.agent, requestId, optionId).catch(fail);
    },

    reply: async (id, requestId, reply, label) => {
      const s = resolve(id, requestId, label);
      if (s) await backend.reply(s.agent, requestId, reply).catch(fail);
    },
  };
});
