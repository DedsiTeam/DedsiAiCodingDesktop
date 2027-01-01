import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

hljs.registerLanguage("csharp", csharp);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("java", java);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("json", json);
hljs.registerLanguage("css", css);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("python", python);
hljs.registerLanguage("go", go);

const EXT_TO_LANG: Record<string, { id: string; label: string; jumpable?: boolean }> = {
  cs: { id: "csharp", label: "C#", jumpable: true },
  ts: { id: "typescript", label: "TypeScript", jumpable: true },
  tsx: { id: "typescript", label: "TypeScript React", jumpable: true },
  js: { id: "javascript", label: "JavaScript", jumpable: true },
  jsx: { id: "javascript", label: "JavaScript React", jumpable: true },
  mjs: { id: "javascript", label: "JavaScript", jumpable: true },
  cjs: { id: "javascript", label: "JavaScript", jumpable: true },
  java: { id: "java", label: "Java", jumpable: true },
  rs: { id: "rust", label: "Rust" },
  json: { id: "json", label: "JSON" },
  css: { id: "css", label: "CSS" },
  scss: { id: "css", label: "SCSS" },
  html: { id: "xml", label: "HTML" },
  xml: { id: "xml", label: "XML" },
  csproj: { id: "xml", label: "MSBuild XML" },
  svg: { id: "xml", label: "SVG" },
  md: { id: "markdown", label: "Markdown" },
  sh: { id: "bash", label: "Shell" },
  zsh: { id: "bash", label: "Shell" },
  sql: { id: "sql", label: "SQL" },
  yml: { id: "yaml", label: "YAML" },
  yaml: { id: "yaml", label: "YAML" },
  py: { id: "python", label: "Python" },
  go: { id: "go", label: "Go" },
};

const CONTROL_WORDS = new Set([
  "if", "else", "for", "foreach", "while", "switch", "catch", "lock", "using",
  "return", "throw", "new", "typeof", "nameof", "sizeof", "await", "yield",
  "case", "default", "delete", "super", "this", "synchronized", "function",
  "class", "interface", "enum", "struct", "record", "public", "private",
  "protected", "internal", "static", "async", "void", "const", "let", "var",
  "import", "export", "from", "try", "finally", "true", "false", "null", "undefined",
]);

export function detectLanguage(path: string): { id: string | null; label: string; jumpable: boolean } {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const info = EXT_TO_LANG[ext];
  if (info) return { id: info.id, label: info.label, jumpable: Boolean(info.jumpable) };
  return { id: null, label: ext ? ext.toUpperCase() : "Plain Text", jumpable: false };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Splits highlight.js HTML into individual lines while properly closing and
 * reopening any spanning `<span ...>` tags across line breaks.
 */
function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const openTags: string[] = [];
  let current = "";
  const tagRe = /<(\/?)span([^>]*)>|\n/g;
  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(html)) !== null) {
    current += html.slice(last, match.index);
    last = tagRe.lastIndex;
    if (match[0] === "\n") {
      current += "</span>".repeat(openTags.length);
      lines.push(current);
      current = openTags.join("");
    } else if (match[1] === "/") {
      openTags.pop();
      current += "</span>";
    } else {
      const open = `<span${match[2]}>`;
      openTags.push(open);
      current += open;
    }
  }
  current += html.slice(last);
  lines.push(current);
  return lines;
}

/**
 * Enhances a highlighted HTML line for C#/TS/JS/Java by tagging method calls
 * and title tokens with `data-symbol` so users can click to jump to definition.
 */
function annotateClickableSymbols(lineHtml: string): string {
  // 1. Tag already-highlighted function/class title spans from highlight.js
  let out = lineHtml.replace(
    /<span class="([^"]*hljs-title[^"]*)">([A-Za-z_$][A-Za-z0-9_$]*)<\/span>/g,
    (full, cls: string, name: string) => {
      if (CONTROL_WORDS.has(name)) return full;
      return `<span class="${cls} code-sym" data-symbol="${name}" title="点击跳转到 ${name} 定义">${name}</span>`;
    },
  );

  // 2. Also tag plain text method calls like `foo(` or `.Bar(` outside HTML tags & comments/strings
  const tokenRe = /(<[^>]+>)|(\b[A-Za-z_$][A-Za-z0-9_$]*)(?=\s*\()/g;
  let inNonCode = 0;
  out = out.replace(tokenRe, (full, tag: string | undefined, ident: string | undefined) => {
    if (tag) {
      if (tag.startsWith("</")) {
        if (inNonCode > 0) inNonCode -= 1;
      } else if (/hljs-(?:comment|string|doctag|regexp|meta)/.test(tag)) {
        inNonCode += 1;
      } else if (inNonCode > 0 && tag.startsWith("<span")) {
        inNonCode += 1;
      }
      return tag;
    }
    if (!ident || inNonCode > 0 || CONTROL_WORDS.has(ident)) return full;
    return `<span class="code-sym" data-symbol="${ident}" title="点击跳转到 ${ident} 定义">${ident}</span>`;
  });

  return out;
}

export function highlightCodeLines(content: string, path: string): { lines: string[]; label: string; jumpable: boolean } {
  const normalized = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lang = detectLanguage(path);
  let html: string;
  if (lang.id) {
    try {
      html = hljs.highlight(normalized, { language: lang.id, ignoreIllegals: true }).value;
    } catch {
      html = escapeHtml(normalized);
    }
  } else {
    html = escapeHtml(normalized);
  }
  let lines = splitHighlightedLines(html);
  if (lang.jumpable) {
    lines = lines.map(annotateClickableSymbols);
  }
  return { lines, label: lang.label, jumpable: lang.jumpable };
}
