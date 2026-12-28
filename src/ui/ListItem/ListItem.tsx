import type { ReactNode } from "react";
import { cx } from "../utils";
import "./ListItem.css";

export interface ListItemProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
  selected?: boolean;
  tooltip?: string;
  onClick?: () => void;
  onDoubleClick?: () => void;
  className?: string;
}

export function ListItem({
  title,
  description,
  icon,
  extra,
  actions,
  selected,
  tooltip,
  onClick,
  onDoubleClick,
  className,
}: ListItemProps) {
  return (
    <div className={cx("ui-list-item", selected && "is-selected", actions != null && "has-actions", className)}>
      <button
        type="button"
        className="ui-list-item__main"
        aria-current={selected || undefined}
        title={tooltip}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      >
        {icon}
        <span className="ui-list-item__text">
          <span className="ui-list-item__title">{title}</span>
          {description != null && <span className="ui-list-item__desc">{description}</span>}
        </span>
        {extra}
      </button>
      {actions != null && <div className="ui-list-item__actions">{actions}</div>}
    </div>
  );
}

export function ChoiceCard({
  icon,
  label,
  hint,
  selected,
  disabled,
  onClick,
}: {
  icon?: ReactNode;
  label: string;
  hint?: string;
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx("ui-choice", selected && "is-selected")}
      aria-pressed={!!selected}
      disabled={disabled}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
      {hint && <small className="ui-choice__hint">{hint}</small>}
    </button>
  );
}
