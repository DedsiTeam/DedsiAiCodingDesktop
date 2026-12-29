import { afterEach, expect, test } from "bun:test";
import { changeTab, closeTab, closeTerminals, openTerminal, terminalPrompt, toggleTerminal, updateDock, useDocks } from "../src/terminal/state";

const state = () => useDocks.getState();
afterEach(() => {
  for (const key of Object.keys(state())) closeTerminals(key);
});

test("各面板独立，新建标签、收起和恢复保留会话", () => {
  openTerminal("a", "/repo");
  openTerminal("b", "/repo");
  const first = state().a.active;
  expect(first).not.toBe(state().b.active);
  openTerminal("a", "/repo", true);
  const second = state().a.active;
  expect(second).not.toBe(first);
  updateDock("a", { expanded: true });
  toggleTerminal("a", "/repo");
  expect(state().a.open).toBe(false);
  expect(state().a.expanded).toBe(false);
  toggleTerminal("a", "/repo");
  expect(state().a.active).toBe(second);
  closeTab("a", second);
  expect(state().a.active).toBe(first);
  closeTerminals("a");
  expect(state().a).toBeUndefined();
  expect(state().b.tabs).toHaveLength(1);
});

test("工作树切换保留旧终端，待确认命令只进入匹配目录", () => {
  openTerminal("a", "/repo");
  const local = state().a.active;
  openTerminal("a", "/tree");
  const tree = state().a.active;
  expect(tree).not.toBe(local);
  openTerminal("a", "/repo", false, "bun test");
  expect(state().a.active).toBe(local);
  expect(state().a.tabs[0].command).toBe("bun test");
  expect(state().a.tabs[1].command).toBeUndefined();
  openTerminal("a", "/repo", false, "bun run check");
  expect(state().a.tabs[0].command).toBe("bun test");
  expect(state().a.tabs[2].command).toBe("bun run check");
  changeTab("a", tree, { status: "exited" });
  openTerminal("a", "/tree", false, "pwd");
  expect(state().a.active).not.toBe(tree);
  expect(state().a.tabs.at(-1)?.cwd).toBe("/tree");
});

test("终端选区加入 AI 草稿，保留多行输出和反引号", () => {
  const output = "中文\n```\nerror";
  expect(terminalPrompt(output, "fix")).toContain("````text\n" + output + "\n````");
  expect(terminalPrompt(output, "explain")).toContain("解释");
  expect(terminalPrompt(output, "add")).toContain(output);
});
