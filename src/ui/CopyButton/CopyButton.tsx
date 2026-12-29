import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { IconButton } from "../Button/Button";
import { cx } from "../utils";
import "./CopyButton.css";

export function CopyButton({
  text,
  getText,
  label,
  className,
}: {
  text?: string;
  getText?: () => string;
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    const value = text ?? getText?.() ?? "";
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <IconButton
      className={cx("ui-copy", copied && "is-copied", className)}
      label={copied ? "已复制" : label}
      size="sm"
      icon={copied ? <Check size={13} /> : <Copy size={13} />}
      onClick={() => void copy()}
    />
  );
}
