import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpCircle, Cable, Check, Palette, RefreshCw, RotateCcw, Settings, SquareTerminal, X } from "lucide-react";
import { RailIcon } from "./components/RailIcon";
import { McpPanel } from "./McpPanel";
import { AGENT_LIST } from "./agents";
import { backend } from "./backend";
import { DEFAULT_THEME_COLOR, THEME_PRESETS, getThemeColor, normalizeHex, resetThemeColor, setThemeColor } from "./theme";
import type { AgentId } from "./types";
import { Button, IconButton, cx } from "./ui";
import "./SettingsPanel.css";

interface CliStatus {
  version?: string | null;
  latest?: string | null;
  checking?: boolean;
  updating?: boolean;
  message?: string;
  error?: string;
}

export function SettingsRailButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <IconButton label="设置" active={open} icon={<RailIcon name="settings" />} onClick={onToggle} />;
}

type SettingsPage = "ui" | "cli" | "mcp";

const PAGE_TITLE: Record<SettingsPage, string> = {
  ui: "UI 设置",
  cli: "CLI 管理",
  mcp: "MCP 连接器",
};

function UiSettingsSection() {
  const [color, setColor] = useState<string>(() => getThemeColor());
  const [hexInput, setHexInput] = useState<string>(() => getThemeColor().toUpperCase());

  const applyColor = (next: string) => {
    const applied = setThemeColor(next);
    setColor(applied);
    setHexInput(applied.toUpperCase());
  };

  const handleHexChange = (value: string) => {
    setHexInput(value);
    const parsed = normalizeHex(value);
    if (parsed) {
      const applied = setThemeColor(parsed);
      setColor(applied);
    }
  };

  const handleHexBlur = () => {
    const parsed = normalizeHex(hexInput);
    if (parsed) applyColor(parsed);
    else setHexInput(color.toUpperCase());
  };

  const handleReset = () => {
    const applied = resetThemeColor();
    setColor(applied);
    setHexInput(applied.toUpperCase());
  };

  const isDefault = color === DEFAULT_THEME_COLOR;

  return (
    <section aria-label="UI 设置">
      <div className="settings-heading">
        <strong>外观与主题</strong>
        <Button size="sm" icon={<RotateCcw size={13} />} disabled={isDefault} onClick={handleReset}>
          恢复默认
        </Button>
      </div>

      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <strong className="settings-card-title">主题色</strong>
            <p className="settings-card-desc">自定义全局强调色（按钮、导航激活态、输入框聚焦边框等），默认为小米橙。</p>
          </div>
          <span className="theme-current-code">{color.toUpperCase()}</span>
        </div>

        <div className="theme-swatches" role="radiogroup" aria-label="预设主题色">
          {THEME_PRESETS.map((preset) => {
            const active = color === preset.color;
            return (
              <button
                key={preset.color}
                type="button"
                role="radio"
                aria-checked={active}
                className={cx("theme-swatch", active && "is-active")}
                onClick={() => applyColor(preset.color)}
              >
                <span className="theme-swatch-color" style={{ background: preset.color }}>
                  {active && <Check size={12} strokeWidth={2.5} />}
                </span>
                <span className="theme-swatch-name">{preset.name}</span>
              </button>
            );
          })}
        </div>

        <div className="theme-custom">
          <span className="theme-custom-label">自定义颜色</span>
          <label className="theme-picker-wrap" title="选择自定义颜色">
            <input
              type="color"
              className="theme-picker-input"
              aria-label="选择自定义主题色"
              value={color}
              onChange={(e) => applyColor(e.target.value)}
            />
            <span className="theme-picker-preview" style={{ background: color }} />
          </label>
          <input
            type="text"
            className="theme-hex-input"
            aria-label="主题色十六进制值"
            value={hexInput}
            maxLength={7}
            spellCheck={false}
            placeholder="#FF6700"
            onChange={(e) => handleHexChange(e.target.value)}
            onBlur={handleHexBlur}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleHexBlur();
            }}
          />
          <div className="spacer" />
          <Button variant="primary" size="sm" onClick={() => undefined} tabIndex={-1}>
            按钮预览
          </Button>
        </div>
      </div>
    </section>
  );
}

export function SettingsWorkspace({
  onClose,
  leaving = false,
  onSlideEnd,
}: {
  onClose: () => void;
  leaving?: boolean;
  onSlideEnd?: () => void;
}) {
  const [page, setPage] = useState<SettingsPage>("ui");
  const [statuses, setStatuses] = useState<Partial<Record<AgentId, CliStatus>>>({});
  const busy = AGENT_LIST.some(({ id }) => {
    const status = statuses[id];
    return status?.updating || status?.checking;
  });
  const initializedRef = useRef(false);

  const setStatus = useCallback((id: AgentId, status: CliStatus) => {
    setStatuses((current) => ({ ...current, [id]: status }));
  }, []);

  const check = useCallback(
    async (id: AgentId, previous?: string) => {
      try {
        const version = await backend.cliVersion(id);
        if (!version) return setStatus(id, { version });
        setStatus(id, { version, checking: true, message: "正在检查更新…" });
        try {
          const latest = await backend.cliUpdateAvailable(id, version);
          const message = latest ? `可更新至 v${latest}` : previous && previous !== version ? "已更新" : "已是最新版";
          setStatus(id, { version, latest, message });
        } catch {
          setStatus(id, { version, message: "无法检查更新" });
        }
      } catch (error) {
        setStatus(id, { error: `检测失败：${error}` });
      }
    },
    [setStatus],
  );

  const refresh = useCallback(() => {
    for (const { id } of AGENT_LIST) {
      setStatus(id, { checking: true });
      void check(id);
    }
  }, [check, setStatus]);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    refresh();
  }, [refresh]);

  async function update(id: AgentId, version: string) {
    setStatus(id, { version, updating: true, message: "更新中…" });
    try {
      await backend.updateCli(id);
      await check(id, version);
    } catch (error) {
      setStatus(id, { version, error: `更新失败：${error}` });
    }
  }

  return (
    <section
      className={cx("settings-workspace", leaving && "is-leaving")}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) onSlideEnd?.();
      }}
    >
      <aside className="settings-side">
        <div className="settings-side-head">
          <Settings size={16} className="settings-head-icon" />
          <span>设置</span>
        </div>
        <nav className="settings-nav" aria-label="设置分类">
          <button
            type="button"
            className={cx("settings-nav-item", page === "ui" && "is-active")}
            aria-current={page === "ui" ? "page" : undefined}
            onClick={() => setPage("ui")}
          >
            <Palette size={15} />
            <span>UI 设置</span>
          </button>
          <button
            type="button"
            className={cx("settings-nav-item", page === "cli" && "is-active")}
            aria-current={page === "cli" ? "page" : undefined}
            onClick={() => setPage("cli")}
          >
            <SquareTerminal size={15} />
            <span>CLI 管理</span>
          </button>
          <button
            type="button"
            className={cx("settings-nav-item", page === "mcp" && "is-active")}
            aria-current={page === "mcp" ? "page" : undefined}
            onClick={() => setPage("mcp")}
          >
            <Cable size={15} />
            <span>MCP 连接器</span>
          </button>
        </nav>
      </aside>

      <div className="settings-main">
        <header className="settings-main-head">
          <h1 className="settings-main-title">{PAGE_TITLE[page]}</h1>
          <IconButton label="关闭设置" icon={<X size={16} />} onClick={onClose} />
        </header>

        <div className="settings-main-body">
          <div className="settings-content">
            {page === "ui" ? (
              <UiSettingsSection />
            ) : page === "mcp" ? (
              <McpPanel />
            ) : (
              <section aria-label="CLI 管理">
                <div className="settings-heading">
                  <strong>命令行工具</strong>
                  <Button size="sm" icon={<RefreshCw size={13} />} disabled={busy} onClick={() => !busy && refresh()}>
                    重新检测
                  </Button>
                </div>
                {AGENT_LIST.map(({ id, name }) => {
                  const { version, latest, message, error } = statuses[id] ?? {};
                  const status = version
                    ? [`已安装 · v${version}`, error || message].filter(Boolean).join(" · ")
                    : error || (version === null ? "未安装" : "检测中…");
                  return (
                    <div className="settings-cli" key={id}>
                      <strong>{name}</strong>
                      <span aria-live="polite" className={error ? "settings-error" : undefined} title={status}>
                        {status}
                      </span>
                      {version && latest && (
                        <Button
                          size="sm"
                          icon={<ArrowUpCircle size={14} />}
                          aria-label={`更新 ${name}`}
                          onClick={() => update(id, version)}
                        >
                          更新
                        </Button>
                      )}
                    </div>
                  );
                })}
                {AGENT_LIST.some(({ id }) => statuses[id]?.latest) && (
                  <small className="settings-note">更新可能中断正在运行的任务，建议等任务结束后再更新。</small>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
