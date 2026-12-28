import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Button, type ButtonProps } from "../Button/Button";
import { Dropdown, type DropdownProps } from "../Dropdown/Dropdown";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string> extends Pick<DropdownProps, "placement" | "align" | "width" | "className"> {
  label: string;
  value: T;
  options: (T | SelectOption<T>)[];
  onChange: (value: T) => void;
  icon?: ReactNode;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  icon,
  variant = "ghost",
  size = "sm",
  ...dropdown
}: SelectProps<T>) {
  const list = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const current = list.find((o) => o.value === value);

  return (
    <Dropdown
      {...dropdown}
      label={label}
      items={list.map((o) => ({
        key: o.value,
        label: o.label,
        description: o.description,
        icon: o.icon,
        disabled: o.disabled,
        checked: o.value === value,
        onSelect: () => onChange(o.value),
      }))}
      trigger={(props) => (
        <Button
          {...props}
          variant={variant}
          size={size}
          icon={icon}
          suffix={<ChevronDown size={12} />}
          aria-label={`${label}：${current?.label ?? value}`}
        >
          {current?.label ?? value}
        </Button>
      )}
    />
  );
}
