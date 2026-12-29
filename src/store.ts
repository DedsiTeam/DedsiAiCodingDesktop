import { create } from "zustand";
import { LEGACY_PANE_WIDTH, sessionCwd, uid } from "./agents";
import { backend, toImageInput, type SessionEvent } from "./backend";
import { applyEvent, settle } from "./chat/transcript";
import { notifySession } from "./notify";
import {
  isInteraction,
  type AgentId,
  type ChatItem,
  type InteractionReply,
  type LayoutMode,
  type Pane,
  type Project,
  type Session,
  type SessionConfig,
} from "./types";

interface Workspace {
  layout: LayoutMode;
  panes: Pane[];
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

  init: () => Promise<void>;
  setError: (error: string | null) => void;
  setLayout: (layout: LayoutMode) => void;
  addPane: () => void;
  closePane: (id: string) => void;
  updatePane: (id: string, patch: Partial<Pane>) => void;
  movePane: (id: string, toIndex: number) => void;
  equalize: () => void;
  toggleMaximize: (id: string) => void;

  bindPane: (paneId: string, agent: AgentId, projectPath: string) => Promise<void>;
  addProject: (path: string) => Promise<Project>;
  removeProject: (path: string) => Promise<void>;
  newSession: (paneId: string) => void;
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
  stop: (id: string) => Promise<void>;
  noteSession: (id: string, text: string, error?: boolean) => void;
  runAgentAction: (id: string, action: "compact" | "review", argument?: string) => Promise<void>;
  decide: (id: string, requestId: string, optionId: string, label: string) => Promise<void>;
  reply: (id: string, requestId: string, reply: InteractionReply, label: string) => Promise<void>;
}

/** Unsent composer input kept while switching between sessions. */
export const composerDrafts = new Map<string, { text: string; images: string[] }>();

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
  a.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase() === b.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

const paneCwd = (pane: Pick<Pane, "worktreePath" | "projectPath">) => pane.worktreePath || pane.projectPath || "";

export function sessionsFor(
  sessions: Record<string, Session>,
  agent: AgentId,
  projectPath: string,
  worktreePath?: string | null,
) {
  return Object.values(sessions)
    .filter((s) => {
      if (s.agent !== agent || s.projectPath !== projectPath) return false;
      if (!worktreePath) return true;
      const cwd = sessionCwd(s);
      return samePath(cwd, projectPath) || samePath(cwd, worktreePath);
    })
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

  const syncPaneSessions = async (agent: AgentId, projectPath: string, worktreePath: string | null) => {
    await syncSessions(agent, projectPath, projectPath);
    if (worktreePath && !samePath(worktreePath, projectPath)) {
      await syncSessions(agent, projectPath, worktreePath);
    }
  };

  const ensurePaneWorktree = async (paneId: string, projectPath: string) => {
    try {
      const worktreePath = await backend.ensureWorktree(paneId, projectPath);
      get().updatePane(paneId, { worktreePath });
      return worktreePath;
    } catch (e) {
      get().updatePane(paneId, { worktreePath: null });
      fail(e);
      return null;
    }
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
            const items = settle(s.items);
            const notice = event.error ?? STOP_NOTICE[event.stopReason];
            if (notice) items.push({ id: uid("n"), kind: "notice", text: notice, error: !!event.error });
            const visible = st.panes.some((p) => p.sessionId === id);
            const next = { ...s, items, status: visible ? "idle" : "done", updatedAt: Date.now() } as Session;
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

  return {
    ready: false,
    error: null,
    available: [],
    defaults: {},
    panes: [],
    sessions: {},
    projects: [],
    maximized: null,
    layout: "row",

    init: async () => {
      try {
        let queue: (SessionEvent & { seq: number })[] = [];
        let timer: ReturnType<typeof setTimeout> | undefined;
        await backend.onEvent((e) => {
          queue.push({ ...e, seq: ++received });
          timer ??= setTimeout(() => {
            const batch = queue;
            queue = [];
            timer = undefined;
            handleEvents(batch);
          }, 30);
        });

        const boot = await backend.bootstrap();
        const ws = (boot.workspace ?? {}) as Partial<Workspace>;
        const panes = (ws.panes ?? []).filter((p) => !p.agent || boot.available.includes(p.agent));
        for (const p of panes) if (p.agent && p.projectPath) restoring.set(p.id, p.sessionId);
        set({
          ready: true,
          available: boot.available,
          projects: boot.projects,
          layout: ws.layout ?? "row",
          panes: panes.map((p) => ({
            ...p,
            sessionId: null,
            customWidth: p.customWidth ?? p.width !== LEGACY_PANE_WIDTH,
          })),
        });

        let saveTimer: ReturnType<typeof setTimeout> | undefined;
        let lastSaved = "";
        useStore.subscribe((st, prev) => {
          if (st.panes === prev.panes && st.layout === prev.layout && st.sessions === prev.sessions) return;
          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            const cur = get();
            const workspace: Workspace = {
              layout: cur.layout,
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
          if (!p.agent || !p.projectPath) continue;
          try {
            const worktreePath = await ensurePaneWorktree(p.id, p.projectPath);
            await syncPaneSessions(p.agent, p.projectPath, worktreePath);
            const list = sessionsFor(get().sessions, p.agent, p.projectPath, worktreePath);
            const cwd = worktreePath || p.projectPath;
            const target =
              list.find((s) => s.remoteId && s.remoteId === p.sessionId) ??
              list[0] ??
              addDraft(p.agent, p.projectPath, cwd);
            get().openSession(p.id, target.id);
          } catch (e) {
            const pane = get().panes.find((x) => x.id === p.id);
            const s = addDraft(p.agent, p.projectPath, paneCwd(pane ?? p) || p.projectPath);
            get().updatePane(p.id, { sessionId: s.id });
            notice(s.id, message(e));
          } finally {
            restoring.delete(p.id);
          }
        }
      } catch (e) {
        set({ ready: true, error: message(e) });
      }
    },

    setError: (error) => set({ error }),
    setLayout: (layout) => set({ layout, maximized: null }),

    addPane: () =>
      set((st) => ({
        panes: [
          ...st.panes,
          {
            id: uid("p"),
            agent: null,
            projectPath: null,
            sessionId: null,
            width: LEGACY_PANE_WIDTH,
            customWidth: false,
            sidebarOpen: true,
          },
        ],
        maximized: null,
      })),

    closePane: (id) =>
      set((st) => ({
        panes: st.panes.filter((p) => p.id !== id),
        maximized: st.maximized === id ? null : st.maximized,
      })),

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

    equalize: () =>
      set((st) => ({ panes: st.panes.map((p) => ({ ...p, customWidth: false })), maximized: null })),

    toggleMaximize: (id) => set((st) => ({ maximized: st.maximized === id ? null : id })),

    bindPane: async (paneId, agent, projectPath) => {
      await get().addProject(projectPath);
      const worktreePath = await ensurePaneWorktree(paneId, projectPath);
      await syncPaneSessions(agent, projectPath, worktreePath);
      const cwd = worktreePath || projectPath;
      const target = sessionsFor(get().sessions, agent, projectPath, worktreePath)[0] ?? addDraft(agent, projectPath, cwd);
      get().updatePane(paneId, { agent, projectPath, worktreePath });
      get().openSession(paneId, target.id);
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
          same(p.projectPath) ? { ...p, agent: null, projectPath: null, sessionId: null, worktreePath: null } : p,
        ),
      }));
    },

    newSession: (paneId) => {
      const pane = get().panes.find((p) => p.id === paneId);
      if (!pane?.agent || !pane.projectPath) return;
      const cwd = paneCwd(pane);
      const existing = sessionsFor(get().sessions, pane.agent, pane.projectPath, pane.worktreePath).find(
        (s) => !s.remoteId && !s.items.length && samePath(sessionCwd(s), cwd),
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
      let pane =
        panes.find((p) => p.sessionId === sessionId) ??
        panes.find((p) => p.agent === s.agent && p.projectPath === s.projectPath);
      if (!pane) {
        get().addPane();
        pane = get().panes[get().panes.length - 1];
        get().updatePane(pane.id, { agent: s.agent, projectPath: s.projectPath });
        void ensurePaneWorktree(pane.id, s.projectPath);
      }
      set({ maximized: null });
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
      composerDrafts.delete(id);
      set((st) => {
        const sessions = { ...st.sessions };
        delete sessions[id];
        const panes = st.panes.map((p) => {
          if (p.sessionId !== id) return p;
          let next = sessionsFor(sessions, s.agent, s.projectPath, p.worktreePath)[0];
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
      patchSession(id, (cur) => ({
        status: "running",
        updatedAt: Date.now(),
        title: cur.remoteId || cur.renamed ? cur.title : (text || "图片").slice(0, 24),
        items: [...cur.items, { id: uid("u"), kind: "user", text, images }],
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
        if (get().sessions[id]?.status !== "running") {
          aborted = true;
          return;
        }
        starting.delete(id);
        await backend.send(s.agent, remoteId, text, images.map(toImageInput));
      } catch (e) {
        notice(id, message(e));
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

    stop: async (id) => {
      const s = get().sessions[id];
      if (!s) return;
      if (!s.remoteId || starting.has(id)) {
        patchSession(id, (c) => ({
          status: "idle",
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
