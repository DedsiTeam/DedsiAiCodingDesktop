import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpCircle, Bot, Cable, Check, Palette, RefreshCw, RotateCcw, Settings, SquareTerminal, X } from "lucide-react";
import { AgentMark } from "./components/Agent";
import { RailIcon } from "./components/RailIcon";
import { McpPanel } from "./McpPanel";
import { AGENT_LIST, AGENTS } from "./agents";
import { getDefaultAi, resolveDefaultAi, setDefaultAi } from "./aiSettings";
import { backend } from "./backend";
import { useStore } from "./store";
import {
  CHAT_WIDTH_OPTIONS,
  DEFAULT_THEME_NAME,
  FONT_SIZE_OPTIONS,
  MONO_FONT_OPTIONS,
  THEME_PRESETS,
  getUiPreferences,
  isDefaultUiPreferences,
  normalizeHex,
  resetAllUiPreferences,
  setChatWidth,
  setFontSize,
  setMonoFont,
  setThemeColor,
  type ChatWidthPreset,
  type FontSizePreset,
  type MonoFontPreset,
  type UiPreferences,
} from "./theme";
import type { AgentId } from "./types";
import { Button, IconButton, Indicator, cx } from "./ui";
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

type SettingsPage = "ui" | "ai" | "cli" | "mcp";

const PAGE_TITLE: Record<SettingsPage, string> = {
  ui: "UI 设置",
  ai: "AI",
  cli: "CLI 管理",
  mcp: "MCP 连接器",
};

function UiSettingsSection() {
  const [prefs, setPrefs] = useState<UiPreferences>(() => getUiPreferences());
  const [hexInput, setHexInput] = useState<string>(() => getUiPreferences().themeColor.toUpperCase());

  const applyColor = (next: string) => {
    const applied = setThemeColor(next);
    setPrefs((prev) => ({ ...prev, themeColor: applied }));
    setHexInput(applied.toUpperCase());
  };

  const handleHexChange = (value: string) => {
    setHexInput(value);
    const parsed = normalizeHex(value);
    if (parsed) {
      const applied = setThemeColor(parsed);
      setPrefs((prev) => ({ ...prev, themeColor: applied }));
    }
  };

  const handleHexBlur = () => {
    const parsed = normalizeHex(hexInput);
    if (parsed) applyColor(parsed);
    else setHexInput(prefs.themeColor.toUpperCase());
  };

  const handleFontSize = (preset: FontSizePreset) => {
    const applied = setFontSize(preset);
    setPrefs((prev) => ({ ...prev, fontSize: applied }));
  };

  const handleChatWidth = (preset: ChatWidthPreset) => {
    const applied = setChatWidth(preset);
    setPrefs((prev) => ({ ...prev, chatWidth: applied }));
  };

  const handleMonoFont = (preset: MonoFontPreset) => {
    const applied = setMonoFont(preset);
    setPrefs((prev) => ({ ...prev, monoFont: applied }));
  };

  const handleReset = () => {
    const reset = resetAllUiPreferences();
    setPrefs(reset);
    setHexInput(reset.themeColor.toUpperCase());
  };

  const isDefault = isDefaultUiPreferences(prefs);
  const currentFontSizeOption = FONT_SIZE_OPTIONS.find((item) => item.id === prefs.fontSize) ?? FONT_SIZE_OPTIONS[1];
  const currentChatWidthOption = CHAT_WIDTH_OPTIONS.find((item) => item.id === prefs.chatWidth) ?? CHAT_WIDTH_OPTIONS[0];
  const currentMonoFontOption = MONO_FONT_OPTIONS.find((item) => item.id === prefs.monoFont) ?? MONO_FONT_OPTIONS[0];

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
            <p className="settings-card-desc">自定义全局强调色（按钮、导航激活态、输入框聚焦边框等），默认为{DEFAULT_THEME_NAME}。</p>
          </div>
          <span className="theme-current-code">{prefs.themeColor.toUpperCase()}</span>
        </div>

        <div className="theme-swatches" role="radiogroup" aria-label="预设主题色">
          {THEME_PRESETS.map((preset) => {
            const active = prefs.themeColor === preset.color;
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
              value={prefs.themeColor}
              onChange={(e) => applyColor(e.target.value)}
            />
            <span className="theme-picker-preview" style={{ background: prefs.themeColor }} />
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

      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <strong className="settings-card-title">界面字号</strong>
            <p className="settings-card-desc">调整全局基准字号，同步缩放界面排版与对话阅读尺寸。</p>
          </div>
          <span className="theme-current-code">{currentFontSizeOption.px}px</span>
        </div>

        <div className="ui-pref-grid ui-pref-grid--3" role="radiogroup" aria-label="界面字号">
          {FONT_SIZE_OPTIONS.map((option) => {
            const active = prefs.fontSize === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={cx("ui-pref-option", active && "is-active")}
                onClick={() => handleFontSize(option.id)}
              >
                <div className="ui-pref-option-head">
                  <span className="ui-pref-option-label">
                    <span>{option.label}</span>
                    <span className="ui-pref-option-meta">{option.px}px</span>
                  </span>
                  {active && <Check size={13} strokeWidth={2.5} className="ui-pref-check" />}
                </div>
                <span className="ui-pref-option-desc">{option.desc}</span>
                <span className="ui-fontsize-sample" style={{ fontSize: `${option.px}px` }}>
                  代码与对话排版预览 Aa 123
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <strong className="settings-card-title">对话宽度</strong>
            <p className="settings-card-desc">控制聊天内容与输入框的最大显示宽度，适配不同屏幕与阅读习惯。</p>
          </div>
          <span className="theme-current-code">
            {currentChatWidthOption.label} · {currentChatWidthOption.valueLabel}
          </span>
        </div>

        <div className="ui-pref-grid ui-pref-grid--4" role="radiogroup" aria-label="对话宽度">
          {CHAT_WIDTH_OPTIONS.map((option) => {
            const active = prefs.chatWidth === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={cx("ui-pref-option", active && "is-active")}
                onClick={() => handleChatWidth(option.id)}
              >
                <div className="ui-pref-option-head">
                  <span className="ui-pref-option-label">{option.label}</span>
                  {active && <Check size={13} strokeWidth={2.5} className="ui-pref-check" />}
                </div>
                <span className="ui-pref-option-meta">{option.valueLabel}</span>
                <span className="ui-width-track" aria-hidden="true">
                  <span className="ui-width-bar" style={{ width: `${Math.round(option.ratio * 100)}%` }} />
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <strong className="settings-card-title">代码与终端字体</strong>
            <p className="settings-card-desc">设置代码块、Diff 视图与内置终端使用的等宽字体栈（需本地已安装对应字体）。</p>
          </div>
          <span className="theme-current-code">{currentMonoFontOption.label}</span>
        </div>

        <div className="ui-pref-grid ui-pref-grid--2" role="radiogroup" aria-label="代码与终端字体">
          {MONO_FONT_OPTIONS.map((option) => {
            const active = prefs.monoFont === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={cx("ui-pref-option", active && "is-active")}
                onClick={() => handleMonoFont(option.id)}
              >
                <div className="ui-pref-option-head">
                  <span className="ui-pref-option-label" style={{ fontFamily: option.stack }}>
                    {option.label}
                  </span>
                  {active && <Check size={13} strokeWidth={2.5} className="ui-pref-check" />}
                </div>
                <span className="ui-pref-option-desc">{option.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="ui-mono-preview" aria-label="等宽字体预览">
          <div className="ui-mono-preview-head">
            <span>代码预览</span>
            <span className="ui-mono-preview-stack">{currentMonoFontOption.stack}</span>
          </div>
          <pre className="ui-mono-preview-code">
            <code>{`const ui = { theme: "${prefs.themeColor}", fontSize: ${currentFontSizeOption.px}, radius: 0 };\nfunction format(n: number) { return n >= 10 ? \`0x\${n}\` : "01IlO0"; }`}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}

function AiSettingsSection({
  statuses,
  busy,
  onRefresh,
}: {
  statuses: Partial<Record<AgentId, CliStatus>>;
  busy: boolean;
  onRefresh: () => void;
}) {
  const storeAvailable = useStore((s) => s.available);
  const [savedDefault, setSavedDefault] = useState<AgentId | null>(() => getDefaultAi());

  const isAvailable = (id: AgentId) => {
    const st = statuses[id];
    if (st && st.version !== undefined) return Boolean(st.version);
    return storeAvailable.includes(id);
  };

  const availableIds = AGENT_LIST.map((a) => a.id).filter(isAvailable);
  const activeDefault =
    savedDefault && availableIds.includes(savedDefault) ? savedDefault : resolveDefaultAi(availableIds);
  const savedUnavailable = Boolean(savedDefault && !availableIds.includes(savedDefault));

  const choose = (id: AgentId) => {
    if (!isAvailable(id)) return;
    setDefaultAi(id);
    setSavedDefault(id);
  };

  return (
    <section aria-label="AI 设置">
      <div className="settings-heading">
        <strong>应用内 AI</strong>
        <Button size="sm" icon={<RefreshCw size={13} />} disabled={busy} onClick={() => !busy && onRefresh()}>
          重新检测
        </Button>
      </div>

      <div className="settings-card">
        <div className="settings-card-head">
          <div>
            <strong className="settings-card-title">默认 AI</strong>
            <p className="settings-card-desc">选择应用内 AI 功能与新建面板默认使用的 Agent，仅已检测可用的 CLI 可选。</p>
          </div>
          <span className="theme-current-code">{activeDefault ? AGENTS[activeDefault].name : "暂无可用"}</span>
        </div>

        <div className="ai-agent-grid" role="radiogroup" aria-label="默认 AI 选择">
          {AGENT_LIST.map(({ id, name }) => {
            const st = statuses[id];
            const ok = isAvailable(id);
            const selected = activeDefault === id && ok;
            const checking = st?.checking && st.version === undefined;
            const statusText = checking
              ? "检测中…"
              : ok
                ? st?.version
                  ? `可用 · v${st.version}`
                  : "可用"
                : st?.error
                  ? "检测失败"
                  : "未安装 CLI";

            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!ok}
                className={cx("ai-agent-card", selected && "is-active")}
                onClick={() => choose(id)}
              >
                <div className="ai-agent-card-top">
                  <AgentMark agent={id} size={26} />
                  {selected && (
                    <span className="ai-agent-badge">
                      <Check size={11} strokeWidth={2.5} />
                      默认
                    </span>
                  )}
                </div>
                <strong className="ai-agent-name">{name}</strong>
                <span className={cx("ai-agent-status", ok && "is-ok")} title={statusText}>
                  {statusText}
                </span>
              </button>
            );
          })}
        </div>

        {savedUnavailable && (
          <small className="settings-note">
            原默认 AI（{AGENTS[savedDefault!].name}）当前不可用，已自动回退至可用项。
          </small>
        )}
        {availableIds.length === 0 && !busy && (
          <small className="settings-note settings-error">
            未检测到可用的 AI CLI，请先在本地安装至少一个支持的命令行工具后点击「重新检测」。
          </small>
        )}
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
            className={cx("settings-nav-item", page === "ai" && "is-active")}
            aria-current={page === "ai" ? "page" : undefined}
            onClick={() => setPage("ai")}
          >
            <Bot size={15} />
            <span>AI</span>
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
            ) : page === "ai" ? (
              <AiSettingsSection statuses={statuses} busy={busy} onRefresh={refresh} />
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
                <div className="settings-cli-list">
                  {AGENT_LIST.map(({ id, name }) => {
                    const { version, latest, checking, updating, message, error } = statuses[id] ?? {};
                    const itemBusy = Boolean(checking || updating);
                    const subtitle = error
                      ? error
                      : updating
                        ? "正在更新到最新版本…"
                        : version
                          ? "已安装本地 CLI"
                          : version === null
                            ? "未检测到本地命令行工具"
                            : "正在检测本地 CLI…";

                    return (
                      <div className="settings-cli" key={id}>
                        <div className="settings-cli-icon">
                          <AgentMark agent={id} size={20} />
                        </div>
                        <strong className="settings-cli-name">{name}</strong>
                        <div className="settings-cli-ver-col">
                          {version ? <span className="settings-cli-version">v{version}</span> : <span className="settings-cli-dash">-</span>}
                        </div>
                        <span
                          aria-live="polite"
                          className={cx("settings-cli-sub", error && "settings-error")}
                          title={subtitle}
                        >
                          {subtitle}
                        </span>
                        <div className="settings-cli-status-col">
                          {itemBusy ? (
                            <span className="settings-cli-badge">
                              <Indicator variant="loading" />
                              <span>{updating ? "更新中…" : "检测中…"}</span>
                            </span>
                          ) : version && latest ? (
                            <Button
                              size="sm"
                              variant="primary"
                              icon={<ArrowUpCircle size={13} />}
                              aria-label={`更新 ${name}`}
                              onClick={() => update(id, version)}
                            >
                              更新至 v{latest}
                            </Button>
                          ) : version && !error ? (
                            <span className="settings-cli-badge is-ok">
                              <Check size={12} strokeWidth={2.5} />
                              <span>{message || "已是最新版"}</span>
                            </span>
                          ) : error ? (
                            <span className="settings-cli-badge is-error">检测异常</span>
                          ) : (
                            <span className="settings-cli-badge is-muted">未安装</span>
                          )}
                        </div>
                        <IconButton
                          className="settings-cli-refresh"
                          size="sm"
                          label={`重新检测 ${name}`}
                          disabled={itemBusy}
                          icon={<RefreshCw size={13} />}
                          onClick={() => {
                            if (itemBusy) return;
                            setStatus(id, { version, checking: true });
                            void check(id, version ?? undefined);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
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
