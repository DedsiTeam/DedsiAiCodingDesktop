import { memo, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { cx } from "../utils";
import "./Markdown.css";

const remark = [remarkGfm];
const rehype: [typeof rehypeHighlight, { detect: boolean; ignoreMissing: boolean }][] = [
  [rehypeHighlight, { detect: false, ignoreMissing: true }],
];

const urlTransform = (url: string, key: string) =>
  key === "href" && /^file:\/\//i.test(url) ? url : defaultUrlTransform(url);

export interface MarkdownProps {
  children: string;
  className?: string;
  onLink?: (href: string) => void;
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
    img: ({ alt }) => <span className="ui-markdown__img">[{alt || "图片"}]</span>,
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
