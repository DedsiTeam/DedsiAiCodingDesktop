import type { CanvasElement } from "./types";

export interface ShapeDef {
  key: string;
  name: string;
  category: string;
  keywords: string;
  defaultWidth: number;
  defaultHeight: number;
  isOpenStroke?: boolean;
}

export const ALL_SHAPES: ShapeDef[] = [
  // 流程图 (10)
  { key: "rect", name: "矩形 / 流程", category: "流程图", keywords: "矩形 流程 方框 rect process", defaultWidth: 200, defaultHeight: 110 },
  { key: "rounded_rect", name: "圆角矩形", category: "流程图", keywords: "圆角 矩形 流程 rounded", defaultWidth: 200, defaultHeight: 110 },
  { key: "pill", name: "起止 / 胶囊", category: "流程图", keywords: "开始 结束 起止 胶囊 pill terminator", defaultWidth: 190, defaultHeight: 84 },
  { key: "diamond", name: "判断 / 菱形", category: "流程图", keywords: "菱形 判断 条件 分支 diamond decision", defaultWidth: 180, defaultHeight: 124 },
  { key: "parallelogram", name: "输入输出", category: "流程图", keywords: "平行四边形 输入 输出 数据 io parallelogram", defaultWidth: 200, defaultHeight: 106 },
  { key: "document", name: "文档", category: "流程图", keywords: "文档 报告 波浪 document", defaultWidth: 190, defaultHeight: 116 },
  { key: "cylinder", name: "数据库", category: "流程图", keywords: "数据库 圆柱 存储 cylinder db database", defaultWidth: 140, defaultHeight: 148 },
  { key: "subprocess", name: "子流程", category: "流程图", keywords: "子流程 模块 subprocess", defaultWidth: 200, defaultHeight: 110 },
  { key: "hexagon", name: "准备 / 六边形", category: "流程图", keywords: "六边形 准备 hexagon preparation", defaultWidth: 190, defaultHeight: 110 },
  { key: "cloud", name: "云朵", category: "流程图", keywords: "云朵 云端 服务 cloud", defaultWidth: 210, defaultHeight: 130 },

  // 基础图形 (8)
  { key: "ellipse", name: "圆形 / 椭圆", category: "基础图形", keywords: "圆 椭圆 正圆 ellipse circle", defaultWidth: 160, defaultHeight: 120 },
  { key: "triangle", name: "三角形", category: "基础图形", keywords: "三角形 正三角 triangle", defaultWidth: 150, defaultHeight: 130 },
  { key: "triangle_down", name: "倒三角形", category: "基础图形", keywords: "倒三角 漏斗 triangle", defaultWidth: 150, defaultHeight: 130 },
  { key: "pentagon", name: "五边形", category: "基础图形", keywords: "五边形 多边形 pentagon", defaultWidth: 146, defaultHeight: 140 },
  { key: "trapezoid", name: "梯形", category: "基础图形", keywords: "梯形 trapezoid", defaultWidth: 190, defaultHeight: 110 },
  { key: "octagon", name: "八边形", category: "基础图形", keywords: "八边形 多边形 octagon", defaultWidth: 146, defaultHeight: 146 },
  { key: "star", name: "五角星", category: "基础图形", keywords: "五角星 星星 收藏 star", defaultWidth: 150, defaultHeight: 144 },
  { key: "cross", name: "十字形", category: "基础图形", keywords: "十字 加号 cross plus", defaultWidth: 140, defaultHeight: 140 },

  // 方向与标注 (6)
  { key: "arrow_right", name: "右箭头", category: "方向与标注", keywords: "右箭头 方向 arrow right", defaultWidth: 190, defaultHeight: 86 },
  { key: "arrow_left", name: "左箭头", category: "方向与标注", keywords: "左箭头 方向 arrow left", defaultWidth: 190, defaultHeight: 86 },
  { key: "arrow_double", name: "双向箭头", category: "方向与标注", keywords: "双向箭头 交互 arrow double", defaultWidth: 200, defaultHeight: 86 },
  { key: "callout", name: "对话气泡", category: "方向与标注", keywords: "气泡 注释 标注 评论 callout", defaultWidth: 200, defaultHeight: 126 },
  { key: "brace_left", name: "左大括号", category: "方向与标注", keywords: "左大括号 括号 注释 分组 brace", defaultWidth: 48, defaultHeight: 150, isOpenStroke: true },
  { key: "brace_right", name: "右大括号", category: "方向与标注", keywords: "右大括号 括号 注释 分组 brace", defaultWidth: 48, defaultHeight: 150, isOpenStroke: true },
];

const SHAPE_MAP = new Map(ALL_SHAPES.map((s) => [s.key, s]));

export function resolveShape(item: CanvasElement): ShapeDef {
  if (item.shapeType && SHAPE_MAP.has(item.shapeType)) {
    return SHAPE_MAP.get(item.shapeType)!;
  }
  if (item.kind === "ellipse") return SHAPE_MAP.get("ellipse")!;
  if (item.kind === "diamond") return SHAPE_MAP.get("diamond")!;
  return SHAPE_MAP.get("rect")!;
}

export function getShape(key: string): ShapeDef {
  return SHAPE_MAP.get(key) ?? SHAPE_MAP.get("rect")!;
}

export function shapeTextPadding(key: string, w: number, h: number): { top: number; right: number; bottom: number; left: number } {
  switch (key) {
    case "diamond":
      return { left: w * 0.16, top: h * 0.14, right: w * 0.16, bottom: h * 0.14 };
    case "ellipse":
      return { left: w * 0.12, top: h * 0.1, right: w * 0.12, bottom: h * 0.1 };
    case "triangle":
      return { left: w * 0.18, top: h * 0.34, right: w * 0.18, bottom: h * 0.08 };
    case "triangle_down":
      return { left: w * 0.18, top: h * 0.08, right: w * 0.18, bottom: h * 0.34 };
    case "cylinder":
      return { left: w * 0.08, top: h * 0.24, right: w * 0.08, bottom: h * 0.12 };
    case "document":
      return { left: 12, top: 10, right: 12, bottom: h * 0.18 };
    case "subprocess":
      return { left: w * 0.15, top: 10, right: w * 0.15, bottom: 10 };
    case "parallelogram":
    case "hexagon":
      return { left: w * 0.18, top: 10, right: w * 0.18, bottom: 10 };
    case "trapezoid":
      return { left: w * 0.16, top: 10, right: w * 0.16, bottom: 10 };
    case "callout":
      return { left: 12, top: 10, right: 12, bottom: h * 0.24 };
    case "star":
      return { left: w * 0.24, top: h * 0.26, right: w * 0.24, bottom: h * 0.22 };
    case "cloud":
      return { left: w * 0.14, top: h * 0.2, right: w * 0.14, bottom: h * 0.16 };
    case "arrow_right":
      return { left: 10, top: 8, right: w * 0.28, bottom: 8 };
    case "arrow_left":
      return { left: w * 0.28, top: 8, right: 10, bottom: 8 };
    case "arrow_double":
      return { left: w * 0.22, top: 8, right: w * 0.22, bottom: 8 };
    default:
      return { left: 12, top: 10, right: 12, bottom: 10 };
  }
}

const f = (n: number) => n.toFixed(2);

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0.1) {
    return `M${f(x)},${f(y)} H${f(x + w)} V${f(y + h)} H${f(x)} Z`;
  }
  return [
    `M${f(x + rad)},${f(y)}`,
    `H${f(x + w - rad)}`,
    `Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + rad)}`,
    `V${f(y + h - rad)}`,
    `Q${f(x + w)},${f(y + h)} ${f(x + w - rad)},${f(y + h)}`,
    `H${f(x + rad)}`,
    `Q${f(x)},${f(y + h)} ${f(x)},${f(y + h - rad)}`,
    `V${f(y + rad)}`,
    `Q${f(x)},${f(y)} ${f(x + rad)},${f(y)} Z`,
  ].join(" ");
}

function regularPolygonPath(w: number, h: number, sides: number, startAngleDeg = -90): string {
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2 - 1;
  const ry = h / 2 - 1;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = ((startAngleDeg + (360 / sides) * i) * Math.PI) / 180;
    pts.push(`${i === 0 ? "M" : "L"}${f(cx + rx * Math.cos(a))},${f(cy + ry * Math.sin(a))}`);
  }
  return `${pts.join(" ")} Z`;
}

/** Build SVG path data for a shape within [0..w, 0..h] (with 1px inset for stroke). */
export function buildShapeSvgPath(key: string, width: number, height: number): { main: string; extra?: string } {
  const w = Math.max(8, width);
  const h = Math.max(8, height);
  const p = 1;
  const iw = w - 2 * p;
  const ih = h - 2 * p;

  switch (key) {
    case "rect":
      return { main: `M${f(p)},${f(p)} H${f(w - p)} V${f(h - p)} H${f(p)} Z` };
    case "rounded_rect":
      return { main: roundedRectPath(p, p, iw, ih, Math.min(12, iw * 0.12, ih * 0.18)) };
    case "pill":
      return { main: roundedRectPath(p, p, iw, ih, ih / 2) };
    case "diamond":
      return { main: `M${f(w / 2)},${f(p)} L${f(w - p)},${f(h / 2)} L${f(w / 2)},${f(h - p)} L${f(p)},${f(h / 2)} Z` };
    case "parallelogram": {
      const skew = iw * 0.18;
      return { main: `M${f(p + skew)},${f(p)} H${f(w - p)} L${f(w - p - skew)},${f(h - p)} H${f(p)} Z` };
    }
    case "document": {
      const wave = ih * 0.14;
      const base = h - p - wave;
      return {
        main: `M${f(p)},${f(p)} H${f(w - p)} V${f(base)} C${f(w * 0.72)},${f(base - wave * 1.1)} ${f(w * 0.36)},${f(h - p + wave * 0.8)} ${f(p)},${f(base)} Z`,
      };
    }
    case "cylinder": {
      const ry = Math.min(ih * 0.16, 20);
      const rx = iw / 2;
      const topY = p + ry;
      const botY = h - p - ry;
      return {
        main: `M${f(p)},${f(topY)} A${f(rx)},${f(ry)} 0 0 1 ${f(w - p)},${f(topY)} V${f(botY)} A${f(rx)},${f(ry)} 0 0 1 ${f(p)},${f(botY)} Z`,
        extra: `M${f(p)},${f(topY)} A${f(rx)},${f(ry)} 0 0 0 ${f(w - p)},${f(topY)}`,
      };
    }
    case "subprocess": {
      const bar = Math.max(10, iw * 0.12);
      return {
        main: `M${f(p)},${f(p)} H${f(w - p)} V${f(h - p)} H${f(p)} Z`,
        extra: `M${f(p + bar)},${f(p)} V${f(h - p)} M${f(w - p - bar)},${f(p)} V${f(h - p)}`,
      };
    }
    case "hexagon": {
      const cut = iw * 0.18;
      return {
        main: `M${f(p + cut)},${f(p)} H${f(w - p - cut)} L${f(w - p)},${f(h / 2)} L${f(w - p - cut)},${f(h - p)} H${f(p + cut)} L${f(p)},${f(h / 2)} Z`,
      };
    }
    case "cloud": {
      return {
        main: [
          `M${f(w * 0.24)},${f(h * 0.82)}`,
          `C${f(w * 0.06)},${f(h * 0.82)} ${f(w * 0.03)},${f(h * 0.56)} ${f(w * 0.16)},${f(h * 0.48)}`,
          `C${f(w * 0.14)},${f(h * 0.24)} ${f(w * 0.36)},${f(h * 0.12)} ${f(w * 0.52)},${f(h * 0.24)}`,
          `C${f(w * 0.64)},${f(h * 0.10)} ${f(w * 0.88)},${f(h * 0.20)} ${f(w * 0.86)},${f(h * 0.44)}`,
          `C${f(w * 0.98)},${f(h * 0.52)} ${f(w * 0.96)},${f(h * 0.82)} ${f(w * 0.78)},${f(h * 0.82)} Z`,
        ].join(" "),
      };
    }
    case "ellipse": {
      const rx = iw / 2;
      const ry = ih / 2;
      return {
        main: `M${f(w / 2)},${f(p)} A${f(rx)},${f(ry)} 0 1 0 ${f(w / 2)},${f(h - p)} A${f(rx)},${f(ry)} 0 1 0 ${f(w / 2)},${f(p)} Z`,
      };
    }
    case "triangle":
      return { main: `M${f(w / 2)},${f(p)} L${f(w - p)},${f(h - p)} L${f(p)},${f(h - p)} Z` };
    case "triangle_down":
      return { main: `M${f(p)},${f(p)} H${f(w - p)} L${f(w / 2)},${f(h - p)} Z` };
    case "pentagon":
      return { main: regularPolygonPath(w, h, 5, -90) };
    case "trapezoid": {
      const inset = iw * 0.16;
      return { main: `M${f(p + inset)},${f(p)} H${f(w - p - inset)} L${f(w - p)},${f(h - p)} H${f(p)} Z` };
    }
    case "octagon": {
      const c = Math.min(iw, ih) * 0.29;
      return {
        main: `M${f(p + c)},${f(p)} H${f(w - p - c)} L${f(w - p)},${f(p + c)} V${f(h - p - c)} L${f(w - p - c)},${f(h - p)} H${f(p + c)} L${f(p)},${f(h - p - c)} V${f(p + c)} Z`,
      };
    }
    case "star": {
      const cx = w / 2;
      const cy = h / 2;
      const rx = iw / 2;
      const ry = ih / 2;
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const rScale = i % 2 === 0 ? 1 : 0.42;
        const a = ((-90 + i * 36) * Math.PI) / 180;
        pts.push(`${i === 0 ? "M" : "L"}${f(cx + rx * rScale * Math.cos(a))},${f(cy + ry * rScale * Math.sin(a))}`);
      }
      return { main: `${pts.join(" ")} Z` };
    }
    case "cross": {
      const a = iw / 3;
      const b = ih / 3;
      return {
        main: `M${f(p + a)},${f(p)} H${f(w - p - a)} V${f(p + b)} H${f(w - p)} V${f(h - p - b)} H${f(w - p - a)} V${f(h - p)} H${f(p + a)} V${f(h - p - b)} H${f(p)} V${f(p + b)} H${f(p + a)} Z`,
      };
    }
    case "arrow_right": {
      const head = Math.min(iw * 0.34, ih * 0.7);
      const shaftTop = p + ih * 0.24;
      const shaftBot = h - p - ih * 0.24;
      return {
        main: `M${f(p)},${f(shaftTop)} H${f(w - p - head)} V${f(p)} L${f(w - p)},${f(h / 2)} L${f(w - p - head)},${f(h - p)} V${f(shaftBot)} H${f(p)} Z`,
      };
    }
    case "arrow_left": {
      const head = Math.min(iw * 0.34, ih * 0.7);
      const shaftTop = p + ih * 0.24;
      const shaftBot = h - p - ih * 0.24;
      return {
        main: `M${f(w - p)},${f(shaftTop)} H${f(p + head)} V${f(p)} L${f(p)},${f(h / 2)} L${f(p + head)},${f(h - p)} V${f(shaftBot)} H${f(w - p)} Z`,
      };
    }
    case "arrow_double": {
      const head = Math.min(iw * 0.24, ih * 0.6);
      const shaftTop = p + ih * 0.24;
      const shaftBot = h - p - ih * 0.24;
      return {
        main: `M${f(p)},${f(h / 2)} L${f(p + head)},${f(p)} V${f(shaftTop)} H${f(w - p - head)} V${f(p)} L${f(w - p)},${f(h / 2)} L${f(w - p - head)},${f(h - p)} V${f(shaftBot)} H${f(p + head)} V${f(h - p)} Z`,
      };
    }
    case "callout": {
      const bodyBot = h - p - ih * 0.22;
      return {
        main: `M${f(p)},${f(p)} H${f(w - p)} V${f(bodyBot)} H${f(p + iw * 0.42)} L${f(p + iw * 0.22)},${f(h - p)} L${f(p + iw * 0.24)},${f(bodyBot)} H${f(p)} Z`,
      };
    }
    case "brace_left": {
      const midY = h / 2;
      return {
        main: `M${f(w - p)},${f(p)} C${f(w * 0.45)},${f(p)} ${f(w * 0.55)},${f(midY)} ${f(p)},${f(midY)} C${f(w * 0.55)},${f(midY)} ${f(w * 0.45)},${f(h - p)} ${f(w - p)},${f(h - p)}`,
      };
    }
    case "brace_right": {
      const midY = h / 2;
      return {
        main: `M${f(p)},${f(p)} C${f(w * 0.55)},${f(p)} ${f(w * 0.45)},${f(midY)} ${f(w - p)},${f(midY)} C${f(w * 0.45)},${f(midY)} ${f(w * 0.55)},${f(h - p)} ${f(p)},${f(h - p)}`,
      };
    }
    default:
      return { main: `M${f(p)},${f(p)} H${f(w - p)} V${f(h - p)} H${f(p)} Z` };
  }
}
