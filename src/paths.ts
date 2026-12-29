const TRAIL = /[.,;:!?，。；：！？)\]}>》】]+$/;
const LINE_SUFFIX = /:(\d+)(?::\d+)?$/;
const WIN_ABS = /^[A-Za-z]:[\\/]/;
const UNC = /^\\\\[^\\/]+[\\/][^\\/]+/;
const RELATIVE =
  /^(?:\.{1,2}[\\/])?(?:[^\\/:*?"<>|\s]+[\\/])+[^\\/:*?"<>|\s]+\.[A-Za-z][A-Za-z0-9]{0,11}$|^\.[\\/][^\\/:*?"<>|\s]+\.[A-Za-z][A-Za-z0-9]{0,11}$/;

const PATH_FINDER =
  /(?:["'`])((?:[A-Za-z]:[\\/]|\\\\)[^"'`\r\n]+?)(?:["'`])|((?:[A-Za-z]:[\\/]|\\\\)[^\s"'`<>|]+)|((?:\.{1,2}[\\/])?(?:[^\s\\/:*?"<>|]+[\\/])+[^\s\\/:*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+(?::\d+)?)?)|(\.[\\/][^\s\\/:*?"<>|]+\.[A-Za-z][A-Za-z0-9]{0,11}(?::\d+(?::\d+)?)?)/g;

export function stripPathDecorations(raw: string): string {
  let text = raw.trim().replace(/^["'`]+|["'`]+$/g, "");
  text = text.replace(TRAIL, "");
  text = text.replace(LINE_SUFFIX, "");
  return text;
}

export function isLocalPath(raw: string): boolean {
  const text = stripPathDecorations(raw);
  return WIN_ABS.test(text) || UNC.test(text) || RELATIVE.test(text);
}

export function resolveLocalPath(raw: string, basePath?: string | null): string | null {
  const text = stripPathDecorations(raw);
  if (!text) return null;
  if (WIN_ABS.test(text) || UNC.test(text)) return text;
  if (!basePath || !RELATIVE.test(text)) return null;
  const root = basePath.replace(/[\\/]+$/, "");
  const relative = text.replace(/^\.[\\/]/, "").replace(/^[\\/]+/, "").replace(/\//g, "\\");
  const joined = `${root}\\${relative}`;
  if (joined.split("\\").includes("..")) return null;
  return joined;
}

export interface PathMatch {
  start: number;
  end: number;
  text: string;
}

export function findLocalPaths(text: string): PathMatch[] {
  const matches: PathMatch[] = [];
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
    matches.push({ start, end: start + value.length, text: value });
  }
  return matches;
}
