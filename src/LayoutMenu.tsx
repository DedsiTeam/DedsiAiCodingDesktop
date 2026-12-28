import { ChevronDown, Columns2, Columns3, GalleryHorizontal, Rows2 } from "lucide-react";
import type { LayoutMode } from "./types";
import { Button, Dropdown, type DropdownEntry } from "./ui";

const LAYOUTS: { id: LayoutMode; label: string; hint: string; Icon: typeof Columns2 }[] = [
  { id: "row", label: "单行滚动", hint: "所有面板排成一行，横向滚动", Icon: GalleryHorizontal },
  { id: "two", label: "一行两个", hint: "每行两个面板，自动往下排列", Icon: Columns2 },
  { id: "one", label: "一行一个", hint: "每行一个面板，自动往下排列", Icon: Rows2 },
];

export function LayoutMenu({
  layout,
  onChange,
  onReset,
  isDefault,
}: {
  layout: LayoutMode;
  onChange: (layout: LayoutMode) => void;
  onReset: () => void;
  isDefault: boolean;
}) {
  const current = LAYOUTS.find((l) => l.id === layout)!;
  const items: DropdownEntry[] = LAYOUTS.map(({ id, label, hint, Icon }) => ({
    key: id,
    label,
    description: hint,
    icon: <Icon size={16} />,
    checked: id === layout,
    onSelect: () => onChange(id),
  }));
  if (layout === "row") {
    items.push("separator", {
      key: "reset",
      label: "恢复默认宽度",
      icon: <Columns3 size={16} />,
      disabled: isDefault,
      onSelect: onReset,
    });
  }

  return (
    <Dropdown
      label="布局"
      align="end"
      width={250}
      items={items}
      trigger={(props) => (
        <Button {...props} icon={<current.Icon size={15} />} suffix={<ChevronDown size={13} />} title="切换布局">
          {current.label}
        </Button>
      )}
    />
  );
}
