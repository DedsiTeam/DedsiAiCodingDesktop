import { memo, useRef, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { CopyButton } from "../CopyButton/CopyButton";
import { isSafeImageSrc, PreviewImage } from "../ImagePreview/ImagePreview";
import { cx } from "../utils";
import "./Markdown.css";

const remark = [remarkGfm, remarkBreaks];
const rehype: [typeof rehypeHighlight, { detect: boolean; ignoreMissing: boolean }][] = [
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
];

const urlTransform = (url: string, key: string) => {
  if (key === "href" && /^file:\/\//i.test(url)) return url;
  if (key === "src" && isSafeImageSrc(url)) return url.trim();
  return defaultUrlTransform(url);
};

export interface MarkdownProps {
  children: string;
  className?: string;
  onLink?: (href: string) => void;
}

function CodePre({ children }: { children?: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  return (
    <pre ref={ref}>
      {children}
      <CopyButton
        label="复制代码"
        getText={() => ref.current?.querySelector("code")?.textContent ?? ref.current?.innerText ?? ""}
      />
    </pre>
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

export const Markdown = memo(function Markdown({ children, className, onLink }: MarkdownProps) {
  const components: Components = {
    a: ({ href, children }) => (
      <Link href={href} onLink={onLink}>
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
        remarkPlugins={remark}
        rehypePlugins={rehype}
        components={components}
        urlTransform={urlTransform}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
});
