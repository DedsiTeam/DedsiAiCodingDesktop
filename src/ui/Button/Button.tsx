import type { ComponentProps, ReactNode } from "react";
import { cx } from "../utils";
import "./Button.css";

export interface ButtonProps extends ComponentProps<"button"> {
  variant?: "primary" | "default" | "ghost";
  size?: "sm" | "md";
  icon?: ReactNode;
  suffix?: ReactNode;
  block?: boolean;
}

export function Button({
  variant = "default",
  size = "md",
  icon,
  suffix,
  block,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cx("ui-btn", `ui-btn--${variant}`, `ui-btn--${size}`, block && "ui-btn--block", className)}
      {...rest}
    >
      {icon}
      {children != null && <span className="ui-btn__label">{children}</span>}
      {suffix}
    </button>
  );
}

export interface IconButtonProps extends Omit<ComponentProps<"button">, "children"> {
  label: string;
  icon: ReactNode;
  variant?: "ghost" | "primary";
  size?: "xs" | "sm" | "md";
  round?: boolean;
  active?: boolean;
}

export function IconButton({
  label,
  icon,
  variant = "ghost",
  size = "md",
  round,
  active,
  className,
  type = "button",
  title,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      title={title ?? label}
      aria-label={label}
      className={cx(
        "ui-icon-btn",
        `ui-icon-btn--${variant}`,
        `ui-icon-btn--${size}`,
        round && "ui-icon-btn--round",
        active && "is-active",
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}
