import { useRef, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { CodeDialog, CodeExpandButton, useCodeDialog } from "../CodeExpand/CodeExpand";
import { CopyButton } from "../CopyButton/CopyButton";
import { cx } from "../utils";
import "./Display.css";

export function Avatar({ text, src, size = 24, muted }: { text: string; src?: string; size?: number; muted?: boolean }) {
  if (src) {
    return <img className="ui-avatar ui-avatar--image" src={src} alt="" aria-hidden draggable={false} style={{ width: size, height: size }} />;
  }
  return (
    <span
      className={cx("ui-avatar", muted && "ui-avatar--muted")}
      style={{ width: size, height: size, fontSize: size * 0.46 }}
      aria-hidden
    >
      {text}
    </span>
  );
}

export function Indicator({
  variant = "idle",
  label,
}: {
  variant?: "idle" | "active" | "attention" | "loading";
  label?: string;
}) {
  return <span className={`ui-indicator ui-indicator--${variant}`} title={label} aria-label={label} />;
}

export interface BadgeProps extends ComponentProps<"button"> {
  variant?: "default" | "strong";
  icon?: ReactNode;
  /** Accent color for a tinted badge. */
  color?: string;
}

export function Badge({ variant = "default", icon, color, className, children, onClick, ...rest }: BadgeProps) {
  const cls = cx("ui-badge", `ui-badge--${variant}`, color && "ui-badge--tinted", className);
  if (!onClick) {
    return (
      <span className={cls} style={color ? ({ "--badge": color } as CSSProperties) : undefined}>
        {icon}
        {children}
      </span>
    );
  }
  return (
    <button type="button" className={cls} onClick={onClick} {...rest}>
      {icon}
      {children}
    </button>
  );
}

export function CodeBlock({ children, filled }: { children: ReactNode; filled?: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  const dialog = useCodeDialog();
  const getText = () => ref.current?.innerText ?? "";
  return (
    <div className="ui-code-wrap">
      <pre ref={ref} className={cx("ui-code", filled && "ui-code--filled")}>
        {children}
      </pre>
      <div className="ui-code-actions">
        <CodeExpandButton onClick={dialog.show} />
        <CopyButton label="复制" getText={getText} />
      </div>
      <CodeDialog open={dialog.open} title="代码" getText={getText} onClose={dialog.hide}>
        {children}
      </CodeDialog>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  children,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="ui-empty">
      {icon}
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {children}
    </div>
  );
}

export function Progress({ value, label, color }: { value: number; label?: string; color?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="ui-progress" role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className="ui-progress__bar" style={{ width: `${v}%`, background: color }} />
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="ui-section-label">{children}</div>;
}
