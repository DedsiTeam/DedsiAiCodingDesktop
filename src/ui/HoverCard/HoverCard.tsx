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
  placement?: "bottom" | "right";
  /** Vertical shift as a fraction of the panel height. Negative moves the panel up. */
  offsetY?: number;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

const GAP = 8;
const EDGE = 8;

/** A panel that opens on hover and can be pinned open by clicking the trigger. */
export function HoverCard({ trigger, children, label, width = 360, placement = "bottom", offsetY = 0, onOpenChange, className }: HoverCardProps) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; maxWidth?: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const close = useCallback(() => {
    clearTimeout(timer.current);
    setOpen(false);
    setPinned(false);
    setPos(null);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    onOpenChangeRef.current?.(open);
  }, [open]);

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
      const panel = panelRef.current;
      const p = panel?.getBoundingClientRect();
      if (!t || !panel || !p) return;
      if (placement === "right") {
        const left = Math.max(EDGE, t.right + GAP);
        const maxWidth = Math.max(0, window.innerWidth - left - EDGE);
        const height = Math.min(p.height, window.innerHeight - EDGE * 2);
        const shifted = t.top + height * offsetY;
        const top = Math.max(EDGE, Math.min(shifted, window.innerHeight - height - EDGE));
        setPos((prev) => (prev && prev.left === left && prev.top === top && prev.maxWidth === maxWidth ? prev : { left, top, maxWidth }));
        return;
      }
      const raw = t.left + t.width / 2 - p.width / 2;
      setPos({ left: Math.max(EDGE, Math.min(raw, window.innerWidth - p.width - EDGE)), top: t.bottom + GAP });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, width, placement, offsetY, pos?.maxWidth]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const n = e.target as Node;
      const el = e.target as Element | null;
      if (el?.closest?.('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"]')) return;
      if (!rootRef.current?.contains(n) && !panelRef.current?.contains(n)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[role="menu"], [role="listbox"]')) return;
      const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      if ([...dialogs].some((dialog) => dialog !== panelRef.current)) return;
      close();
    };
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
            style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width, maxWidth: pos?.maxWidth, visibility: pos ? "visible" : "hidden" }}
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
