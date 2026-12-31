import type { CanvasElement } from "./types";

export interface ContainerDef {
  key: string;
  label: string;
  category: string;
  defaultTitle: string;
  width: number;
  height: number;
  fillHex: string;
  borderHex: string;
}

export const CONTAINER_DEFS: ContainerDef[] = [
  // 选区与画板
  { key: "section", label: "选区", category: "选区与画板", defaultTitle: "选区", width: 520, height: 340, fillHex: "#FAFAFA", borderHex: "#D0D0D0" },
  { key: "frame", label: "画板", category: "选区与画板", defaultTitle: "画板", width: 640, height: 420, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },
  { key: "corkboard", label: "软木板", category: "选区与画板", defaultTitle: "软木板", width: 560, height: 360, fillHex: "#FDF6E9", borderHex: "#DEC7A2" },

  // 常用比例
  { key: "ratio_16_9", label: "16:9", category: "常用比例", defaultTitle: "16:9 画板", width: 640, height: 360, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },
  { key: "ratio_4_3", label: "4:3", category: "常用比例", defaultTitle: "4:3 画板", width: 560, height: 420, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },
  { key: "ratio_1_1", label: "1:1", category: "常用比例", defaultTitle: "1:1 画板", width: 440, height: 440, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },
  { key: "ratio_a4", label: "A4", category: "常用比例", defaultTitle: "A4 文档", width: 420, height: 594, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },

  // 原型画板
  { key: "proto_phone", label: "Phone", category: "原型画板", defaultTitle: "Phone", width: 260, height: 520, fillHex: "#FFFFFF", borderHex: "#C4C9D4" },
  { key: "proto_pad", label: "Pad", category: "原型画板", defaultTitle: "Pad", width: 460, height: 600, fillHex: "#FFFFFF", borderHex: "#C4C9D4" },
  { key: "proto_web", label: "Web", category: "原型画板", defaultTitle: "Web 页面", width: 680, height: 440, fillHex: "#FFFFFF", borderHex: "#C4C9D4" },

  // 泳道与矩阵
  { key: "swimlane_h", label: "水平泳道", category: "泳道与矩阵", defaultTitle: "水平泳道", width: 680, height: 420, fillHex: "#FFFFFF", borderHex: "#C4C9D4" },
  { key: "swimlane_v", label: "垂直泳道", category: "泳道与矩阵", defaultTitle: "垂直泳道", width: 680, height: 420, fillHex: "#FFFFFF", borderHex: "#C4C9D4" },
  { key: "quadrant", label: "坐标轴", category: "泳道与矩阵", defaultTitle: "四象限", width: 560, height: 440, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },
  { key: "matrix_2x2", label: "2×2 矩阵", category: "泳道与矩阵", defaultTitle: "2×2 矩阵", width: 560, height: 420, fillHex: "#FFFFFF", borderHex: "#D0D0D0" },

  // 领域驱动设计
  { key: "ddd_aggregate", label: "聚合边界", category: "领域边界", defaultTitle: "聚合边界 · OrderAggregate", width: 560, height: 490, fillHex: "rgba(255, 103, 0, 0.03)", borderHex: "#FF6700" },
];

const CONTAINER_MAP = new Map(CONTAINER_DEFS.map((c) => [c.key, c]));

export function resolveContainer(item: CanvasElement): ContainerDef {
  if (item.shapeType && CONTAINER_MAP.has(item.shapeType)) {
    return CONTAINER_MAP.get(item.shapeType)!;
  }
  return CONTAINER_DEFS[0];
}
