import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Surface } from "../Surface/Surface";
import { cx } from "../utils";
import "./Collapsible.css";

export interface CollapsibleProps {
  title: ReactNode;
  icon?: ReactNode;
  extra?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function Collapsible({ title, icon, extra, defaultOpen = false, children }: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Surface variant="subtle" className={cx("ui-collapsible", open && "is-open")}>
      <button type="button" className="ui-collapsible__head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {icon}
        <span className="ui-collapsible__title">{title}</span>
        {extra}
        <ChevronRight size={13} className="ui-collapsible__chevron" />
      </button>
      {open && <div className="ui-collapsible__body">{children}</div>}
    </Surface>
  );
}
