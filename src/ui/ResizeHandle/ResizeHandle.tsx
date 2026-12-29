import { useState, type PointerEvent } from "react";
import { cx } from "../utils";
import "./ResizeHandle.css";

export interface ResizeHandleProps {
  label: string;
  value: number;
  min: number;
  max?: number;
  onChange: (value: number) => void;
  onReset?: () => void;
  onActiveChange?: (active: boolean) => void;
}

export function ResizeHandle({ label, value, min, max = Infinity, onChange, onReset, onActiveChange }: ResizeHandleProps) {
  const [active, setActive] = useState(false);

  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const scroller = e.currentTarget.parentElement;
    const pane = e.currentTarget.previousElementSibling;
    const startWidth = pane instanceof HTMLElement ? pane.getBoundingClientRect().width : value;
    const startX = e.clientX;
    const startScroll = scroller?.scrollLeft ?? 0;
    setActive(true);
    onActiveChange?.(true);

    const move = (ev: globalThis.PointerEvent) => {
      const delta = ev.clientX - startX + ((scroller?.scrollLeft ?? 0) - startScroll);
      onChange(Math.round(Math.min(max, Math.max(min, startWidth + delta))));
    };
    const up = () => {
      setActive(false);
      onActiveChange?.(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  return (
    <div
      className={cx("ui-resize", active && "is-active")}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={Number.isFinite(max) ? max : undefined}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          const delta = e.key === "ArrowLeft" ? -10 : 10;
          onChange(Math.min(max, Math.max(min, value + delta)));
        } else if (e.key === "Enter") {
          onReset?.();
        }
      }}
      title={onReset ? "拖动调整宽度，双击恢复默认宽度" : "拖动调整宽度"}
      onPointerDown={start}
      onDoubleClick={onReset}
    />
  );
}
