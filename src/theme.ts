export const DEFAULT_THEME_COLOR = import.meta.env.DEV ? "#0052d9" : "#ff6700";
export const DEFAULT_THEME_NAME = import.meta.env.DEV ? "腾讯蓝" : "小米橙";

const STORAGE_KEY = "dedsi:theme-color";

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
    const saved = localStorage.getItem(STORAGE_KEY);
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
    if (hex === DEFAULT_THEME_COLOR) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, hex);
  } catch {
    // Ignore storage write failures.
  }
  return hex;
}

export function resetThemeColor(): string {
  return setThemeColor(DEFAULT_THEME_COLOR);
}

export function initTheme(): string {
  return applyThemeColor(getThemeColor());
}
