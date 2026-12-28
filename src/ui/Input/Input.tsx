import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { cx } from "../utils";
import "./Input.css";

export interface InputProps extends Omit<ComponentProps<"input">, "prefix" | "size"> {
  prefix?: ReactNode;
  suffix?: ReactNode;
  size?: "sm" | "md";
  dashed?: boolean;
}

export function Input({ prefix, suffix, size = "md", dashed, className, ...rest }: InputProps) {
  return (
    <label className={cx("ui-input", `ui-input--${size}`, dashed && "ui-input--dashed", className)}>
      {prefix}
      <input {...rest} />
      {suffix}
    </label>
  );
}

export interface TextareaProps extends ComponentProps<"textarea"> {
  maxHeight?: number;
}

export function Textarea({ maxHeight = 160, className, value, rows = 1, ...rest }: TextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, [value, maxHeight]);

  return <textarea ref={ref} rows={rows} value={value} className={cx("ui-textarea", className)} {...rest} />;
}
