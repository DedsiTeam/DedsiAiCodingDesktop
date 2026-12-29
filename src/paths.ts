const TRAIL = /[.,;:!?，。；：！？)\]}>》】]+$/;
const LINE_SUFFIX = /:(\d+)(?::\d+)?$/;
const WIN_ABS = /^[A-Za-z]:[\\/]/;
const UNC = /^\\\\[^\\/]+[\\/][^\\/]+/;
const RELATIVE =
  /^(?:\.{1,2}[\\/])?(?:[^\\/:*?"<>|\s]+[\\/])+[^\\/:*?"<>|\s]+\.[A-Za-z][A-Za-z0-9]{0,11}$|^\.[\\/][^\\/:*?"<>|\s]+\.[A-Za-z][A-Za-z0-9]{0,11}$/;

// 只在 macOS 上识别 Unix 绝对路径，并限定常见根目录，避免把 /api/users 这类路由当成文件。
const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
const MAC_ROOT = "/(?:Users|Applications|Volumes|Library|System|private|tmp|var|opt|usr|etc|bin|sbin)";
const MAC_ABS = new RegExp(`^${MAC_ROOT}(?:/[^\\r\\n]*)?$`);
const MAC_FINDER = new RegExp(
  `(?:["'\`])(${MAC_ROOT}/[^"'\`\\r\\n]+?)(?:["'\`])|(${MAC_ROOT}/[^\\s"'\`<>|，。；：！？（）【】《》、]*)`,
  "g",
);

const PATH_FINDER =
  /(?:["'`])((?:[A-Za-z]:[\\/]|\\\\)[^"'`\r\n]+?)(?:["'`])|((?:[A-Za-z]:[\\/]|\\\\)[^\s"'`<>|]+)|((?:\.{1,2}[\\/])?(?:[^\s\\/:*?"<>|]+[\\/])+[^\s\\/:*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+(?::\d+)?)?)|(\.[\\/][^\s\\/:*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+(?::\d+)?)?)/g;

const isMacAbs = (text: string) => IS_MAC && MAC_ABS.test(text);

// Markdown 会把链接里的空格和中文转成百分号编码。
function decodePath(text: string): string {
  if (!IS_MAC || !/%[0-9A-Fa-f]{2}/.test(text)) return text;
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function stripPathDecorations(raw: string): string {
  let text = raw.trim().replace(/^["'`]+|["'`]+$/g, "");
  text = text.replace(TRAIL, "");
  text = text.replace(LINE_SUFFIX, "");
  return text;
}

export function isLocalPath(raw: string): boolean {
  const text = stripPathDecorations(raw);
  return WIN_ABS.test(text) || UNC.test(text) || isMacAbs(text) || RELATIVE.test(text);
}

export function resolveLocalPath(raw: string, basePath?: string | null): string | null {
  const text = stripPathDecorations(raw);
  if (!text) return null;
  if (WIN_ABS.test(text) || UNC.test(text)) return text;
  if (isMacAbs(text)) return decodePath(text);
  if (!basePath || !RELATIVE.test(text)) return null;
  const root = basePath.replace(/[\\/]+$/, "");
  const sep = basePath.startsWith("/") ? "/" : "\\";
  const relative = text.replace(/^\.[\\/]/, "").replace(/^[\\/]+/, "").replace(/[\\/]/g, sep);
  const joined = `${root}${sep}${decodePath(relative)}`;
  if (joined.split(sep).includes("..")) return null;
  return joined;
}

export interface PathMatch {
  start: number;
  end: number;
  text: string;
}

function findMacPaths(text: string): PathMatch[] {
  if (!IS_MAC) return [];
  const matches: PathMatch[] = [];
  for (const match of text.matchAll(MAC_FINDER)) {
    const value = match[1] ?? match[2];
    if (!value || match.index == null) continue;
    const start = match[1] != null ? match.index + 1 : match.index;
    const before = start > 0 ? text[start - 1] : "";
    if (match[2] && /[A-Za-z0-9_./:~-]/.test(before)) continue;
    if (!isMacAbs(stripPathDecorations(value))) continue;
    matches.push({ start, end: start + value.length, text: value });
  }
  return matches;
}

export function findLocalPaths(text: string): PathMatch[] {
  const matches = findMacPaths(text);
  const taken = matches.slice();
  PATH_FINDER.lastIndex = 0;
  for (const match of text.matchAll(PATH_FINDER)) {
    const value = match[1] ?? match[2] ?? match[3] ?? match[4];
    if (!value || match.index == null) continue;
    const start = match[1] != null ? match.index + 1 : match.index;
    const cleaned = stripPathDecorations(value);
    if (!isLocalPath(cleaned)) continue;
    if (/^https?:/i.test(cleaned) || cleaned.includes("://")) continue;
    const before = start > 0 ? text[start - 1] : "";
    if ((match[3] || match[4]) && /[A-Za-z0-9/]/.test(before)) continue;
    const end = start + value.length;
    if (taken.some((m) => start < m.end && end > m.start)) continue;
    matches.push({ start, end, text: value });
  }
  return taken.length ? matches.sort((a, b) => a.start - b.start) : matches;
}
