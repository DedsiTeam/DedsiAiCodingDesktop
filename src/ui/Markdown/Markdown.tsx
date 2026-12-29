import { isValidElement, memo, useRef, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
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
  if (key === "src" && isSafeImageSrc(url)) return url.trim();
  return defaultUrlTransform(url);
};

interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

function linkifyText(value: string): MdNode[] {
  const matches = findLocalPaths(value);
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
        else if (child.type === "inlineCode" && child.value && isLocalPath(child.value)) {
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

function CodePre({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const dialog = useCodeDialog();
  const language = codeLanguage(children);
  const getText = () => ref.current?.querySelector("code")?.textContent ?? ref.current?.innerText ?? "";
  return (
    <div className="ui-md-code">
      <pre ref={ref}>{children}</pre>
      <div className="ui-code-actions">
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
      title={href}
      onClick={(e) => {
        e.preventDefault();
        if (href) onLink?.(href);
      }}
    >
      {children}
    </a>
  );
}

export const Markdown = memo(function Markdown({ children, className, basePath, onLink }: MarkdownProps) {
  const components: Components = {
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
      ) : (
        <span className="ui-markdown__img">[{alt || "图片"}]</span>
      ),
    pre: ({ children }) => <CodePre>{children}</CodePre>,
  };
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
