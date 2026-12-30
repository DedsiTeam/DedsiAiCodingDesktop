import { useMemo, type CSSProperties } from "react";
import { common, createLowlight } from "lowlight";

const lowlight = createLowlight(common);

const LANGUAGES: Record<string, string> = {
  rs: "rust",
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  css: "css",
  scss: "scss",
  less: "less",
  html: "xml",
  htm: "xml",
  xml: "xml",
  svg: "xml",
  md: "markdown",
  markdown: "markdown",
  py: "python",
  go: "go",
  java: "java",
  kt: "kotlin",
  rb: "ruby",
  php: "php",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  cs: "csharp",
  swift: "swift",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "plaintext",
  sql: "sql",
  yml: "yaml",
  yaml: "yaml",
  toml: "ini",
  ini: "ini",
  graphql: "graphql",
  gql: "graphql",
  lua: "lua",
  r: "r",
  diff: "diff",
  patch: "diff",
};

interface HastNode {
  type: string;
  value?: string;
  properties?: { className?: string[] | string };
  children?: HastNode[];
}

interface Piece {
  className?: string;
  text: string;
}

function languageOf(path: string) {
  const name = path.replace(/\\/g, "/").split("/").pop() ?? path;
  if (/^makefile$/i.test(name)) return "makefile";
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const language = LANGUAGES[name.slice(dot + 1).toLowerCase()];
  return language && lowlight.registered(language) ? language : null;
}

function classNameOf(node: HastNode) {
  const value = node.properties?.className;
  if (!value) return undefined;
  return Array.isArray(value) ? value.join(" ") : value;
}

function collect(node: HastNode, inherited: string | undefined, out: Piece[]) {
  if (node.type === "text" && node.value) {
    out.push({ className: inherited, text: node.value });
    return;
  }
  const next = node.type === "element" ? (classNameOf(node) ?? inherited) : inherited;
  for (const child of node.children ?? []) collect(child, next, out);
}

function linesOf(text: string, path: string) {
  const source = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const language = languageOf(path);
  const pieces: Piece[] = [];
  if (language) {
    try {
      collect(lowlight.highlight(language, source), undefined, pieces);
    } catch {
      pieces.push({ text: source });
    }
  } else {
    pieces.push({ text: source });
  }
  const lines: Piece[][] = [[]];
  for (const piece of pieces) {
    piece.text.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ className: piece.className, text: part });
    });
  }
  return lines;
}

export function GitFilePreview({ path, text }: { path: string; text: string }) {
  const lines = useMemo(() => linesOf(text, path), [path, text]);
  return (
    <div
      className="git-file-preview"
      style={{ "--git-code-digits": String(lines.length).length } as CSSProperties}
    >
      {lines.map((line, index) => (
        <div className="git-code-line" key={index}>
          <span className="git-code-no">{index + 1}</span>
          <code>
            {line.map((piece, pieceIndex) =>
              piece.className ? (
                <span className={piece.className} key={pieceIndex}>
                  {piece.text}
                </span>
              ) : (
                piece.text
              ),
            )}
          </code>
        </div>
      ))}
    </div>
  );
}
