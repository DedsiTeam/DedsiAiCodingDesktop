import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { cx } from "../utils";
import "./Dropdown.css";

export interface DropdownItem {
  key: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export type DropdownEntry = DropdownItem | "separator";

export interface DropdownTriggerProps {
  ref: (el: HTMLButtonElement | null) => void;
  onClick: () => void;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls"?: string;
}

export interface DropdownProps {
  items: DropdownEntry[];
  trigger: (props: DropdownTriggerProps) => ReactNode;
  label?: string;
  placement?: "top" | "bottom" | "right";
  align?: "start" | "end";
  width?: number;
  className?: string;
}

const GAP = 6;
const EDGE = 8;

export function Dropdown({ items, trigger, label, placement = "bottom", align = "start", width, className }: DropdownProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = (restoreFocus = false) => {
    setOpen(false);
    setPos(null);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const enabledItems = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(".ui-dropdown__item:not(:disabled)") ?? []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !menuRef.current) return;
    const t = triggerRef.current.getBoundingClientRect();
    const m = menuRef.current.getBoundingClientRect();
    if (placement === "right") {
      const left = Math.max(EDGE, Math.min(t.right + GAP, window.innerWidth - m.width - EDGE));
      const top = Math.max(EDGE, Math.min(t.top, window.innerHeight - m.height - EDGE));
      setPos({ left, top });
    } else {
      const below = t.bottom + GAP;
      const above = t.top - GAP - m.height;
      let top = placement === "top" ? above : below;
      if (placement === "top" && above < EDGE) top = below;
      if (placement === "bottom" && below + m.height > window.innerHeight - EDGE) top = above;
      const rawLeft = align === "end" ? t.right - m.width : t.left;
      const left = Math.max(EDGE, Math.min(rawLeft, window.innerWidth - m.width - EDGE));
      setPos({ left, top: Math.max(EDGE, top) });
    }

    const list = enabledItems();
    (list.find((el) => el.getAttribute("aria-checked") === "true") ?? list[0])?.focus({ preventScroll: true });
  }, [open, placement, align, items.length]);

  useEffect(() => {
    if (!open) return;
    const inside = (n: EventTarget | null) =>
      !!n && (menuRef.current?.contains(n as Node) || triggerRef.current?.contains(n as Node));
    const onDown = (e: PointerEvent) => !inside(e.target) && close();
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && e.target.contains(triggerRef.current)) close();
    };
    const onResize = () => close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return close(true);
      if (e.key === "Tab") return close();
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const list = enabledItems();
      if (!list.length) return;
      const i = list.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === "ArrowDown" ? 1 : -1;
      list[(i + step + list.length) % list.length].focus();
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={cx("ui-dropdown", className)}>
      {trigger({
        ref: (el) => {
          triggerRef.current = el;
        },
        onClick: () => (open ? close() : setOpen(true)),
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": open ? id : undefined,
      })}
      {open &&
        createPortal(
          <div
            id={id}
            ref={menuRef}
            role="menu"
            aria-label={label}
            className="ui-dropdown__menu"
            style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width, opacity: pos ? 1 : 0 }}
          >
            {label && <div className="ui-dropdown__label">{label}</div>}
            {items.map((item, i) =>
              item === "separator" ? (
                <div key={`sep-${i}`} className="ui-dropdown__sep" role="separator" />
              ) : (
                <button
                  key={item.key}
                  type="button"
                  role={item.checked === undefined ? "menuitem" : "menuitemradio"}
                  aria-checked={item.checked}
                  disabled={item.disabled}
                  className={cx("ui-dropdown__item", item.checked && "is-checked")}
                  onClick={() => {
                    close(true);
                    item.onSelect();
                  }}
                >
                  {item.icon}
                  <span className="ui-dropdown__text">
                    <span>{item.label}</span>
                    {item.description && <small>{item.description}</small>}
                  </span>
                  {item.checked && <Check size={14} />}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
