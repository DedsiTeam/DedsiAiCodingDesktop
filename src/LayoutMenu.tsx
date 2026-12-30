import { RailIcon } from "./components/RailIcon";
import type { LayoutMode } from "./types";
import { Dropdown, IconButton, type DropdownEntry } from "./ui";

const LAYOUTS: { id: LayoutMode; label: string }[] = [
  { id: "one", label: "一行一个" },
  { id: "two", label: "一行两个" },
  { id: "three", label: "一行三个" },
  { id: "four", label: "一行四个" },
  { id: "grid", label: "田字布局" },
];

export function LayoutMenu({
  layout,
  onChange,
}: {
  layout: LayoutMode;
  onChange: (layout: LayoutMode) => void;
}) {
  const current = LAYOUTS.find((l) => l.id === layout) ?? LAYOUTS[1];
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
        <IconButton {...props} label={`切换布局（当前为${current.label}）`} icon={<RailIcon name={current.id} />} />
      )}
    />
  );
}
