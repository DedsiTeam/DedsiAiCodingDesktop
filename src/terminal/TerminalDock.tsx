import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown, ArrowUp, ChevronDown, Clipboard, Copy, Eraser, Maximize, MessageSquarePlus,
  Minimize, Play, Plus, Search, SquareTerminal, Trash2, Wrench, X, CircleHelp,
} from "lucide-react";
import { projectName } from "../agents";
import { paneCwd, useStore } from "../store";
import type { Pane } from "../types";
import { Button, ConfirmDialog, IconButton, Textarea, cx } from "../ui";
import { TerminalRuntime } from "./runtime";
import { changeTab, closeTab, openTerminal, runtimes, terminalPrompt, toggleTerminal, updateDock, useDocks, type Tab } from "./state";
import "./TerminalDock.css";

function HeightHandle({ pane }: { pane: Pane }) {
  const set = (height: number | undefined) => useStore.getState().updatePane(pane.id, { terminalHeight: height });
  const drag = useRef<{ y: number; height: number; max: number } | null>(null);
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const dock = e.currentTarget.parentElement!;
    drag.current = { y: e.clientY, height: dock.offsetHeight, max: dock.parentElement!.clientHeight - 158 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const clamp = (n: number, max: number) => Math.max(136, Math.min(max, Math.round(n)));
  return (
    <div
      role="separator" aria-label="调整终端高度" aria-orientation="horizontal" tabIndex={0}
      className="terminal-split" title="上下拖动调整高度，双击恢复默认高度"
      onPointerDown={start}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) set(clamp(d.height + d.y - e.clientY, d.max));
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onDoubleClick={() => set(undefined)}
      onKeyDown={(e) => {
        const dock = e.currentTarget.parentElement!;
        if (e.key === "Enter") set(undefined);
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        set(clamp(dock.offsetHeight + (e.key === "ArrowUp" ? 20 : -20), dock.parentElement!.clientHeight - 158));
      }}
    />
  );
}

type MenuPosition = { x: number; y: number; text: string };

function SelectionMenu({ menu, runtime, pane, dismiss }: {
  menu: MenuPosition; runtime: TerminalRuntime; pane: Pane; dismiss: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (e: globalThis.PointerEvent) => { if (!ref.current?.contains(e.target as Node)) dismiss(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") dismiss(); };
    window.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key);
      window.removeEventListener("resize", dismiss);
    };
  }, [dismiss]);
  const add = (action: Parameters<typeof terminalPrompt>[1]) => {
    updateDock(pane.id, { expanded: false });
    const text = terminalPrompt(menu.text, action);
    window.dispatchEvent(new CustomEvent("terminal-selection", { detail: { paneId: pane.id, text } }));
  };
  const fail = (error: unknown) => useStore.getState().setError(String(error));
  const actions = [
    { name: "复制", Icon: Copy, selection: true, run: () => navigator.clipboard.writeText(menu.text).catch(fail) },
    { name: "粘贴", Icon: Clipboard, run: () => navigator.clipboard.readText().then((text) => runtime.term.paste(text)).catch(fail) },
    { name: "添加到当前对话", Icon: MessageSquarePlus, selection: true, run: () => add("add") },
    { name: "让 AI 解释", Icon: CircleHelp, selection: true, run: () => add("explain") },
    { name: "让 AI 修复", Icon: Wrench, selection: true, run: () => add("fix") },
    { name: "清空终端", Icon: Eraser, run: () => runtime.term.clear() },
  ];
  return createPortal(
    <div ref={ref} role="menu" className="ui-dropdown__menu terminal-menu"
      style={{ left: Math.max(4, Math.min(menu.x, innerWidth - 188)), top: Math.max(4, Math.min(menu.y, innerHeight - 240)) }}>
      {actions.map(({ name, Icon, selection, run }) => (
        <button key={name} type="button" className="ui-dropdown__item" role="menuitem"
          disabled={selection && !menu.text} onClick={() => { dismiss(); void run(); }}>
          <Icon size={14} />{name}
        </button>
      ))}
    </div>, document.body,
  );
}

function TerminalScreen({ pane, tab, searching, setSearching }: {
  pane: Pane; tab: Tab; searching: boolean; setSearching: (value: boolean) => void;
}) {
  const parent = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<MenuPosition | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState(true);
  const runtime = () => runtimes.get(tab.id)!;
  useLayoutEffect(() => {
    const element = parent.current!;
    let rt = runtimes.get(tab.id);
    if (!rt) {
      rt = new TerminalRuntime(pane.id, tab, element);
      runtimes.set(tab.id, rt);
    } else element.append(rt.host);
    const fit = () => {
      if (element.clientWidth && element.clientHeight) rt.fit.fit();
    };
    fit();
    if (tab.command === undefined) rt.term.focus();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => {
      observer.disconnect();
      rt.host.remove();
    };
  }, [tab.id, pane.id]);

  const find = (value: string, previous = false) => {
    setQuery(value);
    if (!value) runtime().term.clearSelection();
    setFound(!value || (previous ? runtime().search.findPrevious(value) : runtime().search.findNext(value)));
  };
  const stopSearch = () => { setSearching(false); runtime().term.focus(); };
  const update = (command?: string) => changeTab(pane.id, tab.id, { command });
  return (
    <div className="terminal-content" onKeyDown={(e) => {
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyF") {
        e.preventDefault();
        setSearching(true);
      }
      if (e.key === "Escape") {
        e.stopPropagation();
        if (searching) stopSearch();
      }
    }}>
      <div ref={parent} className="terminal-viewport" onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, text: runtime().term.getSelection() });
      }} />
      {menu && <SelectionMenu menu={menu} runtime={runtime()} pane={pane} dismiss={() => setMenu(null)} />}
      {searching && (
        <div className="terminal-search">
          <input autoFocus aria-label="搜索终端输出" placeholder="搜索终端输出" value={query}
            aria-invalid={!found} onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") find(query, e.shiftKey); }} />
          <IconButton size="sm" label="上一个" icon={<ArrowUp size={13} />} onClick={() => find(query, true)} />
          <IconButton size="sm" label="下一个" icon={<ArrowDown size={13} />} onClick={() => find(query)} />
          <IconButton size="sm" label="关闭搜索" icon={<X size={13} />} onClick={stopSearch} />
        </div>
      )}
      {tab.command !== undefined && (
        <div className="terminal-review">
          <Textarea autoFocus aria-label="待执行命令" maxHeight={96} value={tab.command} onChange={(e) => update(e.target.value)} />
          <Button size="sm" variant="ghost" onClick={() => update()}>取消</Button>
          <Button size="sm" variant="primary" icon={<Play size={12} />} disabled={tab.status !== "running" || !tab.command.trim()}
            onClick={() => {
              runtime().term.paste(tab.command!.trimEnd());
              runtime().write("\r");
              update();
              runtime().term.focus();
            }}>执行</Button>
        </div>
      )}
    </div>
  );
}

export default function TerminalDock({ pane }: { pane: Pane }) {
  const dock = useDocks((s) => s[pane.id]);
  const [searching, setSearching] = useState(false);
  const [closing, setClosing] = useState<Tab | null>(null);
  const cwd = paneCwd(pane);
  const tab = dock?.tabs.find((t) => t.id === dock.active);
  const activeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (dock?.open && dock.cwd !== cwd) openTerminal(pane.id, cwd);
  }, [pane.id, cwd, dock?.open, dock?.cwd]);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab?.id]);
  if (!dock?.open || !tab) return null;
  return (
    <section className={cx("terminal-dock", dock.expanded && "expanded")} aria-label="终端"
      style={{ height: pane.terminalHeight }}>
      {!dock.expanded && <HeightHandle pane={pane} />}
      <div className="terminal-bar">
        <SquareTerminal className="terminal-mark" size={15} />
        <div className="terminal-tabs" role="tablist" aria-label="终端标签页">
          {dock.tabs.map((t) => (
            <button key={t.id} ref={t.id === tab.id ? activeRef : undefined}
              type="button" role="tab" aria-selected={t.id === tab.id} title={`启动目录：${t.cwd}`}
              onClick={() => {
                updateDock(pane.id, { active: t.id });
                runtimes.get(t.id)?.term.focus();
              }}>
              {t.status !== "running" && <span>{t.status === "exited" ? "已退出 · " : "启动中 · "}</span>}
              {t.shell} {t.number}{t.cwd !== cwd && ` · ${projectName(t.cwd)}`}
            </button>
          ))}
        </div>
        <IconButton label="新建终端" icon={<Plus size={15} />} onClick={() => openTerminal(pane.id, cwd, true)} />
        <IconButton label="搜索终端输出" title="搜索终端输出 (⌘/Ctrl+F)" active={searching}
          icon={<Search size={14} />} onClick={() => setSearching(!searching)} />
        <IconButton label="清空终端" icon={<Eraser size={14} />} onClick={() => runtimes.get(tab.id)?.term.clear()} />
        <IconButton label="关闭终端" icon={<Trash2 size={14} />}
          onClick={() => tab.status === "exited" ? closeTab(pane.id, tab.id) : setClosing(tab)} />
        <IconButton label={dock.expanded ? "还原终端" : "最大化终端"}
          icon={dock.expanded ? <Minimize size={14} /> : <Maximize size={14} />}
          onClick={() => updateDock(pane.id, { expanded: !dock.expanded })} />
        <IconButton label="收起终端" icon={<ChevronDown size={16} />} onClick={() => toggleTerminal(pane.id, cwd)} />
      </div>
      <TerminalScreen key={tab.id} pane={pane} tab={tab} searching={searching} setSearching={setSearching} />
      <ConfirmDialog open={!!closing} title="关闭终端" confirmLabel="结束并关闭"
        onCancel={() => setClosing(null)} onConfirm={() => { if (closing) closeTab(pane.id, closing.id); setClosing(null); }}>
        关闭 {closing?.shell} {closing?.number} 会结束其中运行的进程。需要保留任务时，请收起终端。
      </ConfirmDialog>
    </section>
  );
}
