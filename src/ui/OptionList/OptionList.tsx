import { Check } from "lucide-react";
import { cx } from "../utils";
import "./OptionList.css";

export interface OptionListItem {
  value: string;
  label: string;
  description?: string;
}

export interface OptionListProps {
  label: string;
  options: OptionListItem[];
  value: string[];
  onChange: (value: string[]) => void;
  multiple?: boolean;
}

export function OptionList({ label, options, value, onChange, multiple }: OptionListProps) {
  const toggle = (v: string) => {
    if (!multiple) return onChange([v]);
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  };
  return (
    <div className={cx("ui-options", multiple && "ui-options--multiple")} role={multiple ? "group" : "radiogroup"} aria-label={label}>
      {options.map((o) => {
        const checked = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            role={multiple ? "checkbox" : "radio"}
            aria-checked={checked}
            className={cx("ui-options__item", checked && "is-checked")}
            onClick={() => toggle(o.value)}
          >
            <span className="ui-options__box">{checked && <Check size={10} strokeWidth={3} />}</span>
            <span className="ui-options__text">
              <span>{o.label}</span>
              {o.description && <small>{o.description}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
