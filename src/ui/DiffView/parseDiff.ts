export type DiffRowKind = "hunk" | "add" | "del" | "ctx" | "meta";

export interface DiffRow {
  kind: DiffRowKind;
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface DiffFile {
  path: string | null;
  rows: DiffRow[];
  added: number;
  removed: number;
}

export interface ParsedDiff {
  files: DiffFile[];
  added: number;
  removed: number;
  numbered: boolean;
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

const linesOf = (source: string) => {
  const lines = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

const isPathLine = (line: string) =>
  !!line &&
  !line.startsWith("+") &&
  !line.startsWith("-") &&
  !line.startsWith(" ") &&
  !line.startsWith("@") &&
  !line.startsWith("\\") &&
  (/[\\/]/.test(line) || /\.[A-Za-z0-9]+$/.test(line));

function emptyFile(path: string | null): DiffFile {
  return { path, rows: [], added: 0, removed: 0 };
}

function pushChange(file: DiffFile, kind: "add" | "del" | "ctx", text: string, oldNo?: number, newNo?: number) {
  file.rows.push({ kind, text, oldNo, newNo });
  if (kind === "add") file.added++;
  if (kind === "del") file.removed++;
}

/** Parse a unified diff or the compact +/- diff produced by ACP edit tools. */
export function parseDiff(source: string): ParsedDiff | null {
  const lines = linesOf(source);
  if (!lines.length) return null;

  const numbered = lines.some((line) => HUNK.test(line));
  if (!numbered) {
    const meaningful = lines.filter((line) => line.trim() !== "" && line !== "…");
    const changes = meaningful.filter((line) => line.startsWith("+") || line.startsWith("-"));
    if (!changes.length || meaningful.some((line) => !line.startsWith("+") && !line.startsWith("-") && !isPathLine(line))) {
      return null;
    }
  }

  const files: DiffFile[] = [];
  let file = emptyFile(null);
  let oldNo = 0;
  let newNo = 0;

  const flush = () => {
    if (file.path || file.rows.length) files.push(file);
    file = emptyFile(null);
  };

  for (const line of lines) {
    const hunk = HUNK.exec(line);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      file.rows.push({ kind: "hunk", text: line });
      continue;
    }
    if (line === "…" || line.startsWith("\\")) {
      file.rows.push({ kind: "meta", text: line });
      continue;
    }
    if (numbered && (line.startsWith("diff ") || line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ "))) {
      if (line.startsWith("+++ ")) {
        const path = line.slice(4).replace(/^b\//, "");
        if (file.rows.length) flush();
        file.path = path === "/dev/null" ? file.path : path;
      }
      continue;
    }
    if (line.startsWith("+") || (numbered && line.startsWith("-") && !line.startsWith("---"))) {
      const text = numbered ? line.slice(1) : line.slice(1).replace(/^ /, "");
      if (line.startsWith("+")) {
        pushChange(file, "add", text, undefined, numbered ? newNo++ : undefined);
      } else {
        pushChange(file, "del", text, numbered ? oldNo++ : undefined, undefined);
      }
      continue;
    }
    if (!numbered && line.startsWith("-")) {
      pushChange(file, "del", line.slice(1).replace(/^ /, ""));
      continue;
    }
    if (numbered && line.startsWith(" ")) {
      pushChange(file, "ctx", line.slice(1), oldNo++, newNo++);
      continue;
    }
    if (isPathLine(line) || (!numbered && line.trim() !== "")) {
      if (file.rows.length || file.path) flush();
      file.path = line;
      continue;
    }
    if (line.trim() === "") continue;
    file.rows.push({ kind: "meta", text: line });
  }
  flush();

  const added = files.reduce((sum, item) => sum + item.added, 0);
  const removed = files.reduce((sum, item) => sum + item.removed, 0);
  if (!added && !removed) return null;
  return { files, added, removed, numbered };
}
