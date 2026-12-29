import { expect, mock, test } from "bun:test";
import { backend } from "../src/backend";
import { composerDrafts, paneCwd, sessionsFor, useStore } from "../src/store";

test("独立恢复本地和 Worktree 会话，并保持原项目的 MCP 作用范围", async () => {
  const project = "/repo";
  const tree = "/repo--topic";
  const pane = { agent: "codex", projectPath: project, sessionId: null, width: 600, sidebarOpen: true };
  const panes = [
    { ...pane, id: "local", sidebarWidth: 240 },
    { ...pane, id: "topic", worktreePath: tree },
    { ...pane, id: "missing", worktreePath: "/removed" },
  ];
  const listSessions = mock(async () => []);
  const createSession = mock(async () => ({ id: "remote", config: {} }));
  const saveWorkspace = mock(async (_workspace: { panes: typeof panes }) => {});
  const original = { ...backend };
  Object.assign(backend, {
    onEvent: async () => {},
    bootstrap: async () => ({ workspace: { panes }, projects: [], available: ["codex"] }),
    defaults: async () => ({}),
    checkWorktree: async (_project: string, path: string) => {
      if (path !== tree) throw new Error("missing");
    },
    saveWorkspace,
    listSessions, createSession,
    send: async () => {},
    remove: async () => {},
  });
  const state = useStore.getState;
  try {
    await state().init();
    expect(state().panes[0].sidebarOpen).toBe(false);
    expect(state().panes[0].sidebarWidth).toBe(240);
    state().updatePane("local", { sidebarWidth: 280 });
    expect(state().panes[1].sidebarWidth).toBeUndefined();
    expect(listSessions.mock.calls).toEqual([["codex", project], ["codex", tree]]);
    expect(state().panes[2].agent).toBeNull();
    expect(state().error).toBe("missing");
    const local = state().panes[0].sessionId!;
    const topic = state().panes[1].sessionId!;
    expect(topic).not.toBe(local);
    expect(sessionsFor(state().sessions, "codex", project).map((s) => s.id)).toEqual([local]);
    const content = { text: "draft", images: ["attachment"] };
    composerDrafts.set(local, content);
    await expect(state().setDraftWorktree("local", local, "/removed")).rejects.toThrow("missing");
    expect(state().sessions[local].cwd).toBe(project);
    await state().setDraftWorktree("local", local, tree);
    expect(state().sessions[local].cwd).toBe(tree);
    expect(state().panes[0].sessionId).toBe(local);
    expect(composerDrafts.get(local)).toEqual(content);
    await state().setDraftWorktree("local", local, null);
    expect(state().sessions[local].cwd).toBe(project);
    state().addPane();
    expect(state().panes.at(-1)?.sidebarOpen).toBe(false);
    const extra = state().panes.at(-1)!.id;
    state().updatePane(extra, { agent: "codex", projectPath: project, sessionId: local });
    await state().setDraftWorktree(extra, local, tree);
    const copy = state().panes.at(-1)!.sessionId!;
    expect(copy).not.toBe(local);
    expect(composerDrafts.get(copy)).toEqual(content);
    expect(state().sessions[local].cwd).toBe(project);
    expect(state().sessions[copy].cwd).toBe(tree);
    state().closePane(extra);
    await state().deleteSession(copy);
    await state().send(topic, "test", []);
    await expect(state().setDraftWorktree("topic", topic, null)).rejects.toThrow("会话已开始");
    expect(createSession).toHaveBeenCalledWith("codex", tree, project);
    state().closePane("topic");
    state().focusSession(topic);
    expect(state().panes[0].sessionId).toBe(local);
    expect(paneCwd(state().panes.at(-1)!)).toBe(tree);
    await state().deleteSession(topic);
    expect(state().sessions[state().panes.at(-1)!.sessionId!].cwd).toBe(tree);
    await Bun.sleep(450);
    expect(saveWorkspace.mock.calls.at(-1)?.[0].panes[0].sidebarWidth).toBe(280);
    expect(saveWorkspace.mock.calls.at(-1)?.[0].panes.at(-1)?.worktreePath).toBe(tree);
  } finally {
    Object.assign(backend, original);
  }
});
