import { Columns2, Columns3, Columns4, GalleryHorizontalEnd, LayoutGrid, Sparkles, Square } from "lucide-react";
import { useStore } from "../store";
import type { LayoutMode } from "../types";
import { Dropdown, IconButton, type DropdownEntry } from "../ui";

const LAYOUT_LABEL: Record<LayoutMode, string> = {
  auto: "自动布局",
  two: "左右双列",
  scroll: "横向排列",
  one: "单列全宽",
  three: "三列并排",
  grid: "2×2 网格",
  four: "四列并排",
};

export function LayoutPicker({ visibleCount }: { visibleCount: number }) {
  const layout = useStore((s) => s.layout);
  const { setLayout } = useStore.getState();

  if (visibleCount < 2) return null;

  const items: DropdownEntry[] = [
    {
      key: "auto",
      label: "自动布局",
      description: "随面板数量自动排布",
      icon: <Sparkles size={14} />,
      checked: layout === "auto",
      onSelect: () => setLayout("auto"),
    },
    "separator",
    {
      key: "two",
      label: "左右双列",
      description: "2 列并排，超出自动换行",
      icon: <Columns2 size={14} />,
      checked: layout === "two",
      onSelect: () => setLayout("two"),
    },
    {
      key: "scroll",
      label: "横向排列",
      description: "固定宽度横排，支持左右滚动",
      icon: <GalleryHorizontalEnd size={14} />,
      checked: layout === "scroll",
      onSelect: () => setLayout("scroll"),
    },
    {
      key: "one",
      label: "单列全宽",
      description: "纵向排列，逐个全高",
      icon: <Square size={14} />,
      checked: layout === "one",
      onSelect: () => setLayout("one"),
    },
  ];

  if (visibleCount >= 3) {
    items.push(
      {
        key: "three",
        label: "三列并排",
        description: "3 列并排",
        icon: <Columns3 size={14} />,
        checked: layout === "three",
        onSelect: () => setLayout("three"),
      },
      {
        key: "grid",
        label: "2×2 网格",
        description: "四宫格排布",
        icon: <LayoutGrid size={14} />,
        checked: layout === "grid",
        onSelect: () => setLayout("grid"),
      },
    );
  }

  if (visibleCount >= 4) {
    items.push({
      key: "four",
      label: "四列并排",
      description: "4 列并排",
      icon: <Columns4 size={14} />,
      checked: layout === "four",
      onSelect: () => setLayout("four"),
    });
  }

  return (
    <Dropdown
      label="切换面板布局"
      placement="top"
      align="start"
      width={210}
      items={items}
      trigger={(props) => (
        <IconButton
          {...props}
          size="sm"
          active={layout !== "auto"}
          label={`切换布局（当前：${LAYOUT_LABEL[layout]}）`}
          title={`切换布局（当前：${LAYOUT_LABEL[layout]}）`}
          icon={<LayoutGrid size={15} />}
        />
      )}
    />
  );
}
