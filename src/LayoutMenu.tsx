import { Columns2, GalleryHorizontal, Rows2 } from "lucide-react";
import type { LayoutMode } from "./types";
import { Dropdown, IconButton, type DropdownEntry } from "./ui";

const LAYOUTS: { id: LayoutMode; label: string; Icon: typeof Columns2 }[] = [
  { id: "row", label: "单行滚动", Icon: GalleryHorizontal },
  { id: "two", label: "一行两个", Icon: Columns2 },
  { id: "one", label: "一行一个", Icon: Rows2 },
];

export function LayoutMenu({
  layout,
  onChange,
}: {
  layout: LayoutMode;
  onChange: (layout: LayoutMode) => void;
}) {
  const current = LAYOUTS.find((l) => l.id === layout)!;
  const items: DropdownEntry[] = LAYOUTS.map(({ id, label }) => ({
    key: id,
    label,
    checked: id === layout,
    onSelect: () => onChange(id),
  }));
  return (
    <Dropdown
      align="start"
      placement="right"
      items={items}
      trigger={(props) => (
        <IconButton {...props} label={`切换布局（当前为${current.label}）`} icon={<current.Icon size={17} />} />
      )}
    />
  );
}
