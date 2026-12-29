import { expect, mock, test } from "bun:test";
import { backend, type SessionEvent } from "../src/backend";
import { useStore } from "../src/store";

test("撤回当前轮次，保留排队消息；远端拒绝撤回时保留原记录", async () => {
  const state = useStore.getState;
  const previous = state();
  const original = { ...backend };
  let emit!: (event: SessionEvent) => void;
  const send = mock(async () => "turn");
  const cancel = mock(async () => {});
  const revertTurn = mock(async () => {});
  Object.assign(backend, {
    onEvent: async (fn: typeof emit) => { emit = fn; },
    bootstrap: async () => ({
      workspace: { panes: [{ id: "a", agent: "codex", projectPath: "/example" }] },
      projects: [], available: ["codex"],
    }),
    listSessions: async () => [],
    defaults: async () => ({}),
    createSession: async () => ({ id: "remote", config: {} }),
    saveWorkspace: async () => {},
    send, cancel, revertTurn,
  });
  try {
    await state().init();
    const id = state().panes[0].sessionId!;
    const session = () => state().sessions[id];
    const recall = () => state().recall(id, session().activePrompt!);
    const end = async () => {
      emit({ agent: "codex", sessionId: "remote", event: { type: "turnEnd", stopReason: "interrupted", error: null } });
      await Bun.sleep(60);
    };
    const creating = state().send(id, "误发", []);
    recall();
    await creating;
    expect(send).not.toHaveBeenCalled();
    expect(session().items).toEqual([]);
    await state().send(id, "正文", ["data:image/png;base64,AAAA"]);
    await state().send(id, "下一条", []);
    recall();
    recall();
    await Promise.resolve();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(revertTurn).not.toHaveBeenCalled();
    await end();
    expect(revertTurn).toHaveBeenCalledWith("codex", "remote", "turn");
    expect(session().items).toEqual([]);
    expect(session().status).toBe("idle");
    expect(session().queued[0].text).toBe("下一条");
    expect(send).toHaveBeenCalledTimes(1);

    revertTurn.mockRejectedValueOnce(new Error("unsupported"));
    await state().send(id, "保留", []);
    recall();
    await end();
    expect(session().items.map((item) => item.kind)).toEqual(["user", "notice"]);
    expect(session().recalling).toBe(false);
  } finally {
    useStore.setState(previous, true);
    await Bun.sleep(450);
    Object.assign(backend, original);
  }
});
