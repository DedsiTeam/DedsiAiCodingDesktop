import { expect, test } from "bun:test";
import { useStore } from "../src/store";

test("应用内全屏保留面板布局和侧栏设置，隐藏当前面板时退出全屏", () => {
  const previous = useStore.getState();
  const pane = { agent: null, projectPath: null, sessionId: null, sidebarOpen: false };
  const panes = [{ ...pane, id: "a" }, { ...pane, id: "b", sidebarOpen: true }, { ...pane, id: "c", hidden: true }];
  try {
    useStore.setState({ layout: "two", maximized: null, panes });
    previous.toggleMaximize("b");
    expect(useStore.getState().maximized).toBe("b");
    previous.toggleMaximize("b");
    expect(useStore.getState().maximized).toBeNull();
    expect(useStore.getState().layout).toBe("two");
    expect(useStore.getState().panes).toEqual(panes);
    previous.toggleMaximize("b");
    previous.hidePane("b");
    expect(useStore.getState().maximized).toBeNull();
  } finally {
    useStore.setState(previous, true);
  }
});
