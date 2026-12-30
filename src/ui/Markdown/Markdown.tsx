import { isValidElement, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { SquareTerminal } from "lucide-react";
import { TerminalPane, openTerminal } from "../../terminal/state";
import { IconButton } from "../Button/Button";
import { backend } from "../../backend";
import { findLocalPaths, isLocalPath, resolveLocalPath } from "../../paths";
import { CodeDialog, CodeExpandButton, useCodeDialog } from "../CodeExpand/CodeExpand";
import { CopyButton } from "../CopyButton/CopyButton";
import { isSafeImageSrc, PreviewImage } from "../ImagePreview/ImagePreview";
import { cx } from "../utils";
import "./Markdown.css";

const remark = [remarkGfm, remarkBreaks];
const rehype: [typeof rehypeHighlight, { detect: boolean; ignoreMissing: boolean }][] = [
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
];

const urlTransform = (url: string, key: string) => {
  if (key === "href" && (/^file:\/\//i.test(url) || isLocalPath(url) || /^[A-Za-z]:[\\/]/.test(url))) return url;
  if (key === "src" && (isSafeImageSrc(url) || /^file:\/\//i.test(url) || /^[A-Za-z]:[\\/]/.test(url))) return url.trim();
  return defaultUrlTransform(url);
};

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

const HTTP_URL = /https?:\/\/[^\s<>"'`]+/gi;
const URL_TRAIL = /[.,;:!?，。；：！？)\]}>》】]+$/;

function trimHttpUrl(raw: string): string {
  return raw.replace(URL_TRAIL, "");
}

function isHttpUrl(raw: string): boolean {
  return /^https?:\/\/\S+$/i.test(raw.trim());
}

function findHttpUrls(text: string): { start: number; end: number; text: string }[] {
  const matches: { start: number; end: number; text: string }[] = [];
  for (const match of text.matchAll(HTTP_URL)) {
    if (match.index == null) continue;
    const value = trimHttpUrl(match[0]);
    if (!value) continue;
    matches.push({ start: match.index, end: match.index + value.length, text: value });
  }
  return matches;
}

function linkifyText(value: string): MdNode[] {
  const matches: { start: number; end: number; text: string }[] = [];
  for (const match of [...findHttpUrls(value), ...findLocalPaths(value)].sort((a, b) => a.start - b.start)) {
    const prev = matches[matches.length - 1];
    if (prev && match.start < prev.end) continue;
    matches.push(match);
  }
  if (!matches.length) return [{ type: "text", value }];
  const nodes: MdNode[] = [];
  let cursor = 0;
  for (const match of matches) {
    if (match.start > cursor) nodes.push({ type: "text", value: value.slice(cursor, match.start) });
    nodes.push({
      type: "link",
      url: match.text,
      children: [{ type: "text", value: match.text }],
    });
    cursor = match.end;
  }
  if (cursor < value.length) nodes.push({ type: "text", value: value.slice(cursor) });
  return nodes;
}

function remarkLocalPaths() {
  return (tree: MdNode) => {
    const walk = (node: MdNode) => {
      if (!node.children || node.type === "link" || node.type === "code") return;
      const next: MdNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && child.value) next.push(...linkifyText(child.value));
        else if (child.type === "inlineCode" && child.value && isHttpUrl(child.value)) {
          next.push({ type: "link", url: child.value.trim(), children: [child] });
        } else if (child.type === "inlineCode" && child.value && isLocalPath(child.value)) {
          next.push({ type: "link", url: child.value, children: [child] });
        } else {
          walk(child);
          next.push(child);
        }
      }
      node.children = next;
    };
    walk(tree);
  };
}

export interface MarkdownProps {
  children: string;
  className?: string;
  basePath?: string | null;
  onLink?: (href: string) => void;
}

function codeLanguage(children: ReactNode) {
  const child = Array.isArray(children) ? children[0] : children;
  if (!isValidElement<{ className?: string }>(child) || typeof child.props.className !== "string") return null;
  return /(?:^|\s)language-([\w+-]+)/.exec(child.props.className)?.[1] ?? null;
}

function CodePre({ children, cwd }: { children?: ReactNode; cwd?: string | null }) {
  const paneId = useContext(TerminalPane);
  const ref = useRef<HTMLPreElement>(null);
  const dialog = useCodeDialog();
  const language = codeLanguage(children);
  const getText = () => ref.current?.querySelector("code")?.textContent ?? ref.current?.innerText ?? "";
  return (
    <div className="ui-md-code">
      <pre ref={ref}>{children}</pre>
      <div className="ui-code-actions">
        {paneId && cwd && /^(sh|shell|bash|zsh|fish|powershell|ps1|pwsh|cmd|batch|bat)$/i.test(language ?? "") && (
          <IconButton size="sm" label="发送到终端，确认后执行" icon={<SquareTerminal size={14} />}
            onClick={() => openTerminal(paneId, cwd, false, getText().trimEnd())} />
        )}
        <CodeExpandButton onClick={dialog.show} />
        <CopyButton label="复制代码" getText={getText} />
      </div>
      <CodeDialog
        open={dialog.open}
        title={language ? `代码 · ${language}` : "代码"}
        markdown
        getText={getText}
        onClose={dialog.hide}
      >
        {children}
      </CodeDialog>
    </div>
  );
}

function Link({ href, children, onLink }: { href?: string; children?: ReactNode; onLink?: (href: string) => void }) {
  return (
    <a
      href={href}
      title={href && /^https?:\/\//i.test(href) ? `${href}\nCtrl+单击在浏览器中打开` : href}
      onClick={(e) => {
        e.preventDefault();
        if (!href) return;
        if (/^https?:\/\//i.test(href) && !(e.ctrlKey || e.metaKey)) return;
        onLink?.(href);
      }}
    >
      {children}
    </a>
  );
}

function LocalImage({ cwd, src, alt }: { cwd: string; src: string; alt: string }) {
  const [data, setData] = useState<string | null>();
  useEffect(() => {
    let active = true;
    try {
      let path = src;
      if (/^file:\/\//i.test(src)) {
        const url = new URL(src);
        if (url.host) throw new Error("非本地图片");
        path = url.pathname.replace(/^\/([A-Za-z]:\/)/, "$1");
      }
      path = decodeURIComponent(path);
      if (/^[\\/]{2}/.test(path) || !/\.(png|jpe?g|gif|webp)$/i.test(path)) throw new Error("不支持的图片路径");
      backend.previewImage(cwd, path).catch(() => null).then((value) => {
        if (active) setData(value);
      });
    } catch {
      setData(null);
    }
    return () => { active = false; };
  }, [cwd, src]);
  return data ? (
    <PreviewImage className="ui-markdown__thumb" src={data} alt={alt} />
  ) : (
    <span className="ui-markdown__img" title={src}>{alt}（{data === null ? "无法读取本地图片" : "加载中…"}）</span>
  );
}

export const Markdown = memo(function Markdown({ children, className, basePath, onLink }: MarkdownProps) {
  const components = useMemo<Components>(() => ({
    a: ({ href, children }) => (
      <Link
        href={href}
        onLink={(target) => {
          const local = resolveLocalPath(target, basePath);
          onLink?.(local ?? target);
        }}
      >
        {children}
      </Link>
    ),
    img: ({ src, alt }) =>
      isSafeImageSrc(src) ? (
        <PreviewImage className="ui-markdown__thumb" src={src.trim()} alt={alt || "图片"} />
      ) : basePath && typeof src === "string" && src ? (
        <LocalImage key={src} cwd={basePath} src={src} alt={alt || "图片"} />
      ) : (
        <span className="ui-markdown__img">[{alt || "图片"}]</span>
      ),
    pre: ({ children }) => <CodePre cwd={basePath}>{children}</CodePre>,
    table: ({ children }) => (
      <div className="ui-md-table">
        <table>{children}</table>
      </div>
    ),
  }), [basePath, onLink]);
  return (
    <div className={cx("ui-markdown", className)}>
      <ReactMarkdown
        remarkPlugins={[...remark, remarkLocalPaths]}
        rehypePlugins={rehype}
        components={components}
        urlTransform={urlTransform}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
