import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "../utils";
import "./HoverCard.css";

export interface HoverCardTriggerProps {
  onClick: () => void;
  "aria-expanded": boolean;
  "aria-controls"?: string;
}

export interface HoverCardProps {
  trigger: (props: HoverCardTriggerProps) => ReactNode;
  children: ReactNode;
  label: string;
  width?: number;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

const GAP = 8;
const EDGE = 8;

/** A panel that opens on hover and can be pinned open by clicking the trigger. */
export function HoverCard({ trigger, children, label, width = 360, onOpenChange, className }: HoverCardProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();

  const close = useCallback(() => {
    clearTimeout(timer.current);
    setOpen(false);
    setPinned(false);
    setPos(null);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  const enter = () => {
    clearTimeout(timer.current);
    if (!open) timer.current = setTimeout(() => setOpen(true), 120);
  };
  const leave = () => {
    clearTimeout(timer.current);
    if (!pinned) timer.current = setTimeout(close, 220);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const t = rootRef.current?.getBoundingClientRect();
      const p = panelRef.current?.getBoundingClientRect();
      if (!t || !p) return;
      const raw = t.left + t.width / 2 - p.width / 2;
      setPos({ left: Math.max(EDGE, Math.min(raw, window.innerWidth - p.width - EDGE)), top: t.bottom + GAP });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, width]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!rootRef.current?.contains(n) && !panelRef.current?.contains(n)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  return (
    <div ref={rootRef} className={cx("ui-hover-card", className)} onMouseEnter={enter} onMouseLeave={leave}>
      {trigger({
        onClick: () => {
          if (pinned) return close();
          clearTimeout(timer.current);
          setOpen(true);
          setPinned(true);
        },
        "aria-expanded": open,
        "aria-controls": open ? id : undefined,
      })}
      {open &&
        createPortal(
          <div
            id={id}
            ref={panelRef}
            role="dialog"
            aria-label={label}
            className="ui-hover-card__panel"
            style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width, visibility: pos ? "visible" : "hidden" }}
            onMouseEnter={enter}
            onMouseLeave={leave}
          >
            {children}
          </div>,
          document.body,
        )}
    </div>
  );
}
