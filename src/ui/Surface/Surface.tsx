import type { ComponentProps } from "react";
import { cx } from "../utils";
import "./Surface.css";

export interface SurfaceProps extends ComponentProps<"div"> {
  variant?: "glass" | "card" | "subtle";
}

export function Surface({ variant = "card", className, ...rest }: SurfaceProps) {
  return <div className={cx("ui-surface", `ui-surface--${variant}`, className)} {...rest} />;
}
