import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from "lucide-react";
import { cx } from "../utils";
import "./DatePicker.css";

export interface DatePickerProps {
  value: string; // "YYYY-MM-DD" or ""
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
}

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDate(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function addDays(base: Date, days: number): Date {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days);
  return next;
}

export function DatePicker({ value, onChange, placeholder = "选择日期", label = "选择日期" }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const parsed = useMemo(() => parseDate(value), [value]);
  const todayStr = useMemo(() => formatDate(new Date()), []);

  const [viewYear, setViewYear] = useState(() => (parsed ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsed ?? new Date()).getMonth());
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const base = parsed ?? new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());

    const place = () => {
      const el = triggerRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const popW = 264;
      const popH = 316;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - popW - 8));
      const spaceBelow = window.innerHeight - r.bottom;
      const top = spaceBelow >= popH + 8 ? r.bottom + 4 : Math.max(8, r.top - popH - 4);
      setPos({ top, left });
    };
    place();

    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
    };
  }, [open, parsed]);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    // Monday = 0, Sunday = 6
    const startOffset = (first.getDay() + 6) % 7;
    const startDate = new Date(viewYear, viewMonth, 1 - startOffset);
    const list: { dateStr: string; day: number; inMonth: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i);
      list.push({
        dateStr: formatDate(d),
        day: d.getDate(),
        inMonth: d.getMonth() === viewMonth,
      });
    }
    return list;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const selectDate = (str: string) => {
    onChange(str);
    setOpen(false);
  };

  return (
    <div className="ui-datepicker">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        className={cx("ui-datepicker__trigger", open && "is-open", !value && "is-empty")}
        onClick={() => setOpen((o) => !o)}
      >
        <Calendar size={14} className="ui-datepicker__icon" />
        <span className="ui-datepicker__value">{value || placeholder}</span>
        {value && (
          <span
            role="button"
            tabIndex={-1}
            className="ui-datepicker__clear"
            title="清除日期"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
          >
            <X size={12} />
          </span>
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="ui-datepicker__pop"
            style={{ top: pos.top, left: pos.left }}
            role="dialog"
            aria-label={label}
          >
            <div className="ui-datepicker__head">
              <div className="ui-datepicker__nav">
                <button type="button" className="ui-datepicker__nav-btn" title="上一年" onClick={() => shiftMonth(-12)}>
                  <ChevronsLeft size={14} />
                </button>
                <button type="button" className="ui-datepicker__nav-btn" title="上一月" onClick={() => shiftMonth(-1)}>
                  <ChevronLeft size={14} />
                </button>
              </div>
              <span className="ui-datepicker__month">
                {viewYear} 年 {viewMonth + 1} 月
              </span>
              <div className="ui-datepicker__nav">
                <button type="button" className="ui-datepicker__nav-btn" title="下一月" onClick={() => shiftMonth(1)}>
                  <ChevronRight size={14} />
                </button>
                <button type="button" className="ui-datepicker__nav-btn" title="下一年" onClick={() => shiftMonth(12)}>
                  <ChevronsRight size={14} />
                </button>
              </div>
            </div>

            <div className="ui-datepicker__weekdays">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="ui-datepicker__grid">
              {cells.map((c) => {
                const isSelected = value === c.dateStr;
                const isToday = todayStr === c.dateStr;
                return (
                  <button
                    key={c.dateStr}
                    type="button"
                    className={cx(
                      "ui-datepicker__day",
                      !c.inMonth && "is-outside",
                      isToday && "is-today",
                      isSelected && "is-selected",
                    )}
                    onClick={() => selectDate(c.dateStr)}
                  >
                    {c.day}
                  </button>
                );
              })}
            </div>

            <div className="ui-datepicker__foot">
              <button type="button" className="ui-datepicker__quick" onClick={() => selectDate(formatDate(new Date()))}>
                今天
              </button>
              <button
                type="button"
                className="ui-datepicker__quick"
                onClick={() => selectDate(formatDate(addDays(new Date(), 1)))}
              >
                明天
              </button>
              <button
                type="button"
                className="ui-datepicker__quick"
                onClick={() => selectDate(formatDate(addDays(new Date(), 7)))}
              >
                下周
              </button>
              <div className="spacer" />
              {value && (
                <button type="button" className="ui-datepicker__quick is-clear" onClick={() => selectDate("")}>
                  清除
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
