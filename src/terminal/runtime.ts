import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { backend } from "../backend";
import { useStore } from "../store";
import { changeTab, type Tab } from "./state";

const fail = (e: unknown) => useStore.getState().setError(String(e));

export class TerminalRuntime {
  readonly host = document.createElement("div");
  readonly fit = new FitAddon();
  readonly search = new SearchAddon();
  readonly term = new Terminal({
    allowTransparency: true,
    cursorStyle: "bar", cursorBlink: true, scrollback: 5000,
    fontFamily: '"JetBrains Mono", Menlo, Consolas, monospace',
    fontSize: 13, lineHeight: 1.22, minimumContrastRatio: 4.5,
    rightClickSelectsWord: false,
    theme: {
      background: "#ffffff00", foreground: "#182440", cursor: "#235fb9",
      selectionBackground: "#729cec66", black: "#19233a", red: "#ae233f",
      green: "#087148", yellow: "#885800", blue: "#174da8", magenta: "#883294",
      cyan: "#006b82", white: "#545e72", brightBlack: "#616c82", brightWhite: "#34435b",
      brightRed: "#cd2346", brightGreen: "#008453", brightBlue: "#245ecd",
      brightMagenta: "#a738ac", brightCyan: "#007c99", brightYellow: "#a25d00",
    },
  });
  private disposed = false;
  private running = false;
  private exited = false;
  private id: string;
  private ready: Promise<void>;
  private writes = Promise.resolve();

  constructor(pane: string, tab: Tab, parent: HTMLElement) {
    const id = this.id = tab.id;
    this.host.className = "terminal-screen";
    parent.append(this.host);
    const term = this.term;
    term.loadAddon(this.fit);
    term.loadAddon(this.search);
    term.loadAddon(new WebLinksAddon((_, uri) => {
      if (/^https?:\/\//i.test(uri)) void backend.openLink(uri).catch(fail);
    }));
    term.open(this.host);
    this.fit.fit();
    let parsed = 0;
    const output = new Channel<ArrayBuffer | number>((payload) => {
      if (this.disposed) return;
      if (typeof payload === "number") {
        this.exited = true;
        this.running = false;
        term.options.disableStdin = true;
        term.writeln(`\r\n\x1b[90m进程已退出 · 退出码 ${payload}\x1b[0m`);
        changeTab(pane, id, { status: "exited" });
        return;
      }
      term.write(new Uint8Array(payload), () => {
        parsed += payload.byteLength;
        if (parsed >= 65536 && !this.disposed) {
          void invoke("terminal_ack", { id, count: parsed }).catch(fail);
          parsed = 0;
        }
      });
    });
    this.ready = invoke<string>("terminal_open", { id, cwd: tab.cwd, cols: term.cols, rows: term.rows, output })
      .then((shell) => {
        if (this.disposed || this.exited) return;
        this.running = true;
        changeTab(pane, id, { shell, status: "running" });
        this.resize();
      }).catch((error) => {
        if (this.disposed) return;
        this.exited = true;
        term.options.disableStdin = true;
        term.writeln(`启动终端失败：${String(error)}`);
        changeTab(pane, id, { status: "exited" });
      });
    term.onData((data) => this.write(data));
    term.onResize(() => this.resize());
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyF") return false;
      if (e.ctrlKey && e.code === "Backquote") return false;
      if ((e.metaKey || (e.ctrlKey && e.shiftKey)) && e.code === "KeyC" && term.hasSelection()) {
        e.preventDefault();
        void navigator.clipboard.writeText(term.getSelection()).catch(fail);
        return false;
      }
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyV") return false;
      return true;
    });
  }

  private resize() {
    if (this.running) void invoke("terminal_resize", { id: this.id, cols: this.term.cols, rows: this.term.rows }).catch(fail);
  }

  write(data: string) {
    this.writes = this.writes.then(async () => {
      await this.ready;
      if (this.running && !this.disposed) await invoke("terminal_write", { id: this.id, data });
    }).catch(fail);
  }

  dispose() {
    this.disposed = true;
    this.term.dispose();
    this.host.remove();
    void this.ready.then(() => {
      if (!this.exited) return invoke("terminal_close", { id: this.id });
    }).catch(fail);
  }
}
