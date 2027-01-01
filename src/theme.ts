export const DEFAULT_THEME_COLOR = import.meta.env.DEV ? "#0052d9" : "#ff6700";
export const DEFAULT_THEME_NAME = import.meta.env.DEV ? "腾讯蓝" : "小米橙";

const STORAGE_KEY_THEME = "dedsi:theme-color";
const STORAGE_KEY_FONT_SIZE = "dedsi:font-size";
const STORAGE_KEY_CHAT_WIDTH = "dedsi:chat-width";
const STORAGE_KEY_MONO_FONT = "dedsi:mono-font";

export interface ThemePreset {
  name: string;
  color: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  { name: "小米橙", color: "#ff6700" },
  { name: "蚂蚁蓝", color: "#1677ff" },
  { name: "飞书蓝", color: "#3370ff" },
  { name: "腾讯蓝", color: "#0052d9" },
  { name: "苹果蓝", color: "#0071e3" },
  { name: "钉钉蓝", color: "#0089ff" },
  { name: "微信绿", color: "#07c160" },
  { name: "翡翠绿", color: "#10a37f" },
  { name: "靛青蓝", color: "#4f46e5" },
  { name: "暮光紫", color: "#7c3aed" },
  { name: "哔哩粉", color: "#fb7299" },
  { name: "抖音红", color: "#fe2c55" },
  { name: "京东红", color: "#e1251b" },
  { name: "陶土橙", color: "#d97757" },
  { name: "琥珀金", color: "#d97706" },
  { name: "石墨黑", color: "#1f2329" },
];

export type FontSizePreset = "compact" | "standard" | "comfortable";
export const DEFAULT_FONT_SIZE: FontSizePreset = "standard";

export interface FontSizeOption {
  id: FontSizePreset;
  label: string;
  px: number;
  desc: string;
}

export const FONT_SIZE_OPTIONS: FontSizeOption[] = [
  { id: "compact", label: "紧凑", px: 12, desc: "更高信息密度" },
  { id: "standard", label: "标准", px: 14, desc: "默认均衡排版" },
  { id: "comfortable", label: "宽松", px: 16, desc: "更轻松的阅读体验" },
];

export type ChatWidthPreset = "auto" | "standard" | "wide" | "full";
export const DEFAULT_CHAT_WIDTH: ChatWidthPreset = "auto";

export interface ChatWidthOption {
  id: ChatWidthPreset;
  label: string;
  valueLabel: string;
  maxWidth: string;
  gutter: string;
  ratio: number;
}

export const CHAT_WIDTH_OPTIONS: ChatWidthOption[] = [
  { id: "auto", label: "自动", valueLabel: "响应式", maxWidth: "1280px", gutter: "clamp(4rem, 6cqi, 8rem)", ratio: 0.78 },
  { id: "standard", label: "标准", valueLabel: "820px", maxWidth: "820px", gutter: "clamp(4rem, 6cqi, 8rem)", ratio: 0.56 },
  { id: "wide", label: "宽屏", valueLabel: "1160px", maxWidth: "1160px", gutter: "clamp(4rem, 6cqi, 8rem)", ratio: 0.84 },
  { id: "full", label: "铺满", valueLabel: "100%", maxWidth: "100%", gutter: "2rem", ratio: 1 },
];

export type MonoFontPreset = "default" | "menlo" | "ptmono" | "courier";
export const DEFAULT_MONO_FONT: MonoFontPreset = "default";

export interface MonoFontOption {
  id: MonoFontPreset;
  label: string;
  desc: string;
  stack: string;
}

export const MONO_FONT_OPTIONS: MonoFontOption[] = [
  {
    id: "default",
    label: "现代等宽",
    desc: "SF Mono / Cascadia Code",
    stack: 'ui-monospace, "SF Mono", "Cascadia Code", "Segoe UI Mono", monospace',
  },
  {
    id: "menlo",
    label: "Menlo / Consolas",
    desc: "经典 IDE 等宽字形",
    stack: 'Menlo, Consolas, "DejaVu Sans Mono", monospace',
  },
  {
    id: "ptmono",
    label: "PT Mono",
    desc: "清爽几何比例与斜杠零",
    stack: '"PT Mono", "Andale Mono", "Lucida Console", monospace',
  },
  {
    id: "courier",
    label: "Courier New",
    desc: "经典打字机衬线等宽",
    stack: '"Courier New", Courier, monospace',
  },
];

export interface UiPreferences {
  themeColor: string;
  fontSize: FontSizePreset;
  chatWidth: ChatWidthPreset;
  monoFont: MonoFontPreset;
}

export function normalizeHex(raw: string): string | null {
  const s = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`.toLowerCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return `#${s}`.toLowerCase();
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const f = 1 - amount;
  return rgbToHex(r * f, g * f, b * f);
}

function deriveTokens(hex: string) {
  if (hex === "#ff6700") {
    return {
      theme: "#ff6700",
      hover: "#f06000",
      text: "#983900",
      line: "rgba(255, 103, 0, 0.42)",
      soft: "rgba(255, 103, 0, 0.10)",
    };
  }
  const [r, g, b] = hexToRgb(hex);
  // Relative luminance in [0, 1] to keep --theme-text readable on light surfaces.
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const textDarken = lum > 0.6 ? 0.5 : lum > 0.35 ? 0.38 : 0.18;
  return {
    theme: hex,
    hover: darken(hex, 0.1),
    text: darken(hex, textDarken),
    line: `rgba(${r}, ${g}, ${b}, 0.42)`,
    soft: `rgba(${r}, ${g}, ${b}, 0.10)`,
  };
}

export function applyThemeColor(color: string): string {
  const hex = normalizeHex(color) ?? DEFAULT_THEME_COLOR;
  const tokens = deriveTokens(hex);
  const root = document.documentElement.style;
  root.setProperty("--theme", tokens.theme);
  root.setProperty("--theme-hover", tokens.hover);
  root.setProperty("--theme-text", tokens.text);
  root.setProperty("--theme-line", tokens.line);
  root.setProperty("--theme-soft", tokens.soft);
  return hex;
}

export function getThemeColor(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_THEME);
    if (saved) {
      const hex = normalizeHex(saved);
      if (hex) return hex;
    }
  } catch {
    // Ignore storage read failures.
  }
  return DEFAULT_THEME_COLOR;
}

export function setThemeColor(color: string): string {
  const hex = applyThemeColor(color);
  try {
    if (hex === DEFAULT_THEME_COLOR) localStorage.removeItem(STORAGE_KEY_THEME);
    else localStorage.setItem(STORAGE_KEY_THEME, hex);
  } catch {
    // Ignore storage write failures.
  }
  return hex;
}

export function resetThemeColor(): string {
  return setThemeColor(DEFAULT_THEME_COLOR);
}

export function getFontSize(): FontSizePreset {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_FONT_SIZE);
    if (saved === "compact" || saved === "standard" || saved === "comfortable") return saved;
  } catch {
    // Ignore storage read failures.
  }
  return DEFAULT_FONT_SIZE;
}

export function applyFontSize(preset: FontSizePreset): FontSizePreset {
  const option = FONT_SIZE_OPTIONS.find((item) => item.id === preset) ?? FONT_SIZE_OPTIONS[1];
  document.documentElement.style.fontSize = `${option.px}px`;
  return option.id;
}

export function setFontSize(preset: FontSizePreset): FontSizePreset {
  const applied = applyFontSize(preset);
  try {
    if (applied === DEFAULT_FONT_SIZE) localStorage.removeItem(STORAGE_KEY_FONT_SIZE);
    else localStorage.setItem(STORAGE_KEY_FONT_SIZE, applied);
  } catch {
    // Ignore storage write failures.
  }
  return applied;
}

export function getChatWidth(): ChatWidthPreset {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_CHAT_WIDTH);
    if (saved === "auto" || saved === "standard" || saved === "wide" || saved === "full") return saved;
  } catch {
    // Ignore storage read failures.
  }
  return DEFAULT_CHAT_WIDTH;
}

export function applyChatWidth(preset: ChatWidthPreset): ChatWidthPreset {
  const option = CHAT_WIDTH_OPTIONS.find((item) => item.id === preset) ?? CHAT_WIDTH_OPTIONS[0];
  const root = document.documentElement.style;
  root.setProperty("--chat-max-width", option.maxWidth);
  root.setProperty("--chat-gutter", option.gutter);
  return option.id;
}

export function setChatWidth(preset: ChatWidthPreset): ChatWidthPreset {
  const applied = applyChatWidth(preset);
  try {
    if (applied === DEFAULT_CHAT_WIDTH) localStorage.removeItem(STORAGE_KEY_CHAT_WIDTH);
    else localStorage.setItem(STORAGE_KEY_CHAT_WIDTH, applied);
  } catch {
    // Ignore storage write failures.
  }
  return applied;
}

export function getMonoFont(): MonoFontPreset {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_MONO_FONT);
    if (saved === "default" || saved === "menlo" || saved === "ptmono" || saved === "courier") return saved;
  } catch {
    // Ignore storage read failures.
  }
  return DEFAULT_MONO_FONT;
}

export function applyMonoFont(preset: MonoFontPreset): MonoFontPreset {
  const option = MONO_FONT_OPTIONS.find((item) => item.id === preset) ?? MONO_FONT_OPTIONS[0];
  document.documentElement.style.setProperty("--mono", option.stack);
  return option.id;
}

export function setMonoFont(preset: MonoFontPreset): MonoFontPreset {
  const applied = applyMonoFont(preset);
  try {
    if (applied === DEFAULT_MONO_FONT) localStorage.removeItem(STORAGE_KEY_MONO_FONT);
    else localStorage.setItem(STORAGE_KEY_MONO_FONT, applied);
  } catch {
    // Ignore storage write failures.
  }
  return applied;
}

export function getUiPreferences(): UiPreferences {
  return {
    themeColor: getThemeColor(),
    fontSize: getFontSize(),
    chatWidth: getChatWidth(),
    monoFont: getMonoFont(),
  };
}

export function isDefaultUiPreferences(prefs: UiPreferences): boolean {
  return (
    prefs.themeColor === DEFAULT_THEME_COLOR &&
    prefs.fontSize === DEFAULT_FONT_SIZE &&
    prefs.chatWidth === DEFAULT_CHAT_WIDTH &&
    prefs.monoFont === DEFAULT_MONO_FONT
  );
}

export function resetAllUiPreferences(): UiPreferences {
  const themeColor = setThemeColor(DEFAULT_THEME_COLOR);
  const fontSize = setFontSize(DEFAULT_FONT_SIZE);
  const chatWidth = setChatWidth(DEFAULT_CHAT_WIDTH);
  const monoFont = setMonoFont(DEFAULT_MONO_FONT);
  return {
    themeColor,
    fontSize,
    chatWidth,
    monoFont,
  };
}

export function initTheme(): string {
  document.documentElement.removeAttribute("data-color-scheme");
  try {
    localStorage.removeItem("dedsi:color-scheme");
  } catch {
    // Ignore storage errors.
  }
  const color = applyThemeColor(getThemeColor());
  applyFontSize(getFontSize());
  applyChatWidth(getChatWidth());
  applyMonoFont(getMonoFont());
  return color;
}
