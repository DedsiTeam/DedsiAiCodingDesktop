import type { CanvasDocumentRecord, CanvasFolderRecord, CanvasViewRecord } from "../backend";

export type CanvasFolder = CanvasFolderRecord;
export type CanvasDocument = CanvasDocumentRecord;
export type CanvasView = CanvasViewRecord;

export type ElementKind =
  | "note"
  | "text"
  | "rectangle"
  | "arrow"
  | "ellipse"
  | "diamond"
  | "image"
  | "todo"
  | "container"
  | "ddd";

export type CanvasTextAlign = "left" | "center" | "right";
export type CanvasVerticalAlign = "top" | "center" | "bottom";
export type AnchorPort = "top" | "right" | "bottom" | "left";
export type ArrowRoute = "ortho" | "straight" | "curved";
export type ResizeHandleDir = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface CanvasElement {
  id: string;
  kind: ElementKind;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: number;
  from?: string | null;
  to?: string | null;
  fromPort?: AnchorPort | null;
  toPort?: AnchorPort | null;
  route?: ArrowRoute | null;
  fillHex?: string | null;
  textHex?: string | null;
  fontSize?: number | null;
  fontFamily?: string | null;
  bold?: boolean;
  textAlign?: CanvasTextAlign | null;
  textVAlign?: CanvasVerticalAlign | null;
  zIndex?: number;
  strokeWidth?: number | null;
  dashed?: boolean;
  bidirectional?: boolean;
  shapeType?: string | null;
  animated?: boolean;
  borderHex?: string | null;
  imagePath?: string | null;
  todoTitle?: string | null;
  todoStatusLabel?: string | null;
  todoPriorityLabel?: string | null;
  todoId?: string | null;
  groupId?: string | null;
  locked?: boolean;
}

export interface ColorPreset {
  name: string;
  fill: string;
  border: string;
  text: string;
}

export const NOTE_COLORS: ColorPreset[] = [
  { name: "暖黄", fill: "#FFF8D6", border: "#E8D27C", text: "#333333" },
  { name: "浅橙", fill: "#FFF0E5", border: "#F4B183", text: "#333333" },
  { name: "浅蓝", fill: "#EBF4FF", border: "#9DC3F7", text: "#1F2937" },
  { name: "浅绿", fill: "#ECFDF3", border: "#86EFAC", text: "#1F2937" },
  { name: "浅紫", fill: "#F5F0FF", border: "#C4B5FD", text: "#1F2937" },
  { name: "浅粉", fill: "#FFF0F5", border: "#F9A8D4", text: "#1F2937" },
  { name: "纯白", fill: "#FFFFFF", border: "#D0D0D0", text: "#333333" },
  { name: "浅灰", fill: "#F5F5F5", border: "#CCCCCC", text: "#333333" },
];

export const STROKE_COLORS = [
  "#333333",
  "#FF6700",
  "#2563EB",
  "#15803D",
  "#D97706",
  "#DC2626",
  "#6D4CE6",
  "#757575",
];

export function createElementId(): string {
  return `el_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function resolveColors(el: CanvasElement): { fill: string; border: string; text: string } {
  const preset = NOTE_COLORS[Math.abs(el.color ?? 0) % NOTE_COLORS.length] ?? NOTE_COLORS[0];
  if (el.kind === "text") {
    return {
      fill: el.fillHex ?? "transparent",
      border: el.borderHex ?? "transparent",
      text: el.textHex ?? "#333333",
    };
  }
  if (el.kind === "note") {
    return {
      fill: el.fillHex ?? preset.fill,
      border: el.borderHex ?? preset.border,
      text: el.textHex ?? preset.text,
    };
  }
  if (el.kind === "arrow") {
    return {
      fill: "transparent",
      border: el.borderHex ?? el.fillHex ?? "#424242",
      text: el.textHex ?? "#333333",
    };
  }
  return {
    fill: el.fillHex ?? "#FFFFFF",
    border: el.borderHex ?? "#D0D0D0",
    text: el.textHex ?? "#333333",
  };
}

export interface Point {
  x: number;
  y: number;
}

export function getPortPoint(el: CanvasElement, port: AnchorPort): Point {
  switch (port) {
    case "top":
      return { x: el.x + el.width / 2, y: el.y };
    case "right":
      return { x: el.x + el.width, y: el.y + el.height / 2 };
    case "bottom":
      return { x: el.x + el.width / 2, y: el.y + el.height };
    case "left":
      return { x: el.x, y: el.y + el.height / 2 };
  }
}

export function getNearestPort(el: CanvasElement, px: number, py: number): AnchorPort {
  const ports: AnchorPort[] = ["top", "right", "bottom", "left"];
  let best: AnchorPort = "right";
  let bestDist = Infinity;
  for (const p of ports) {
    const pt = getPortPoint(el, p);
    const d = Math.hypot(px - pt.x, py - pt.y);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

function portNormal(port: AnchorPort): Point {
  switch (port) {
    case "top":
      return { x: 0, y: -1 };
    case "right":
      return { x: 1, y: 0 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
  }
}

function autoPorts(from: CanvasElement, to: CanvasElement): { fromPort: AnchorPort; toPort: AnchorPort } {
  const fc = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const tc = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const dx = tc.x - fc.x;
  const dy = tc.y - fc.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? { fromPort: "right", toPort: "left" } : { fromPort: "left", toPort: "right" };
  }
  return dy >= 0 ? { fromPort: "bottom", toPort: "top" } : { fromPort: "top", toPort: "bottom" };
}

export interface ArrowGeometry {
  path: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  startAngle: number;
  endAngle: number;
  mid: Point;
  segments: [Point, Point][];
}

/** Build SVG path, arrow angles, midpoint, and hit-test segments for a connector. */
export function buildConnectorGeometry(
  p1: Point,
  p2: Point,
  fp: AnchorPort,
  tp: AnchorPort,
  route: ArrowRoute,
): ArrowGeometry {
  if (route === "straight") {
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    return {
      path: `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} L${p2.x.toFixed(1)},${p2.y.toFixed(1)}`,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      startAngle: angle + Math.PI,
      endAngle: angle,
      mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
      segments: [[p1, p2]],
    };
  }

  if (route === "curved") {
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const offset = Math.max(40, Math.min(180, dist * 0.42));
    const n1 = portNormal(fp);
    const n2 = portNormal(tp);
    const c1 = { x: p1.x + n1.x * offset, y: p1.y + n1.y * offset };
    const c2 = { x: p2.x + n2.x * offset, y: p2.y + n2.y * offset };
    // Midpoint on cubic bezier at t = 0.5
    const mid = {
      x: 0.125 * p1.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * p2.x,
      y: 0.125 * p1.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * p2.y,
    };
    // Approximate curve with 8 segments for hit-testing
    const pts: Point[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      const mt = 1 - t;
      pts.push({
        x: mt * mt * mt * p1.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p2.x,
        y: mt * mt * mt * p1.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p2.y,
      });
    }
    const segments: [Point, Point][] = [];
    for (let i = 0; i < pts.length - 1; i++) segments.push([pts[i], pts[i + 1]]);
    const endAngle = Math.atan2(p2.y - c2.y, p2.x - c2.x);
    const startAngle = Math.atan2(p1.y - c1.y, p1.x - c1.x);
    return {
      path: `M${p1.x.toFixed(1)},${p1.y.toFixed(1)} C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      startAngle,
      endAngle,
      mid,
      segments,
    };
  }

  // Orthogonal (polyline) route — BoardMix flowchart style
  const stub = 24;
  const n1 = portNormal(fp);
  const n2 = portNormal(tp);
  const s1 = { x: p1.x + n1.x * stub, y: p1.y + n1.y * stub };
  const s2 = { x: p2.x + n2.x * stub, y: p2.y + n2.y * stub };

  const horiz1 = fp === "left" || fp === "right";
  const horiz2 = tp === "left" || tp === "right";
  const pts: Point[] = [p1, s1];

  if (horiz1 && horiz2) {
    const midX = (s1.x + s2.x) / 2;
    const forward = (fp === "right" && s2.x >= s1.x) || (fp === "left" && s2.x <= s1.x);
    if (forward) {
      pts.push({ x: midX, y: s1.y }, { x: midX, y: s2.y });
    } else {
      const midY = (s1.y + s2.y) / 2;
      pts.push({ x: s1.x, y: midY }, { x: s2.x, y: midY });
    }
  } else if (!horiz1 && !horiz2) {
    const midY = (s1.y + s2.y) / 2;
    const forward = (fp === "bottom" && s2.y >= s1.y) || (fp === "top" && s2.y <= s1.y);
    if (forward) {
      pts.push({ x: s1.x, y: midY }, { x: s2.x, y: midY });
    } else {
      const midX = (s1.x + s2.x) / 2;
      pts.push({ x: midX, y: s1.y }, { x: midX, y: s2.y });
    }
  } else if (horiz1 && !horiz2) {
    pts.push({ x: s2.x, y: s1.y });
  } else {
    pts.push({ x: s1.x, y: s2.y });
  }
  pts.push(s2, p2);

  // Deduplicate adjacent identical points
  const clean: Point[] = [];
  for (const pt of pts) {
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.5) clean.push(pt);
  }

  const segments: [Point, Point][] = [];
  let totalLen = 0;
  for (let i = 0; i < clean.length - 1; i++) {
    segments.push([clean[i], clean[i + 1]]);
    totalLen += Math.hypot(clean[i + 1].x - clean[i].x, clean[i + 1].y - clean[i].y);
  }
  // Find midpoint along polyline length
  let mid = clean[Math.floor(clean.length / 2)] ?? p1;
  let acc = 0;
  const half = totalLen / 2;
  for (const [a, b] of segments) {
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + segLen >= half && segLen > 0) {
      const t = (half - acc) / segLen;
      mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      break;
    }
    acc += segLen;
  }

  const lastSeg = segments[segments.length - 1];
  const firstSeg = segments[0];
  const endAngle = lastSeg ? Math.atan2(lastSeg[1].y - lastSeg[0].y, lastSeg[1].x - lastSeg[0].x) : 0;
  const startAngle = firstSeg ? Math.atan2(firstSeg[0].y - firstSeg[1].y, firstSeg[0].x - firstSeg[1].x) : 0;

  return {
    path: clean.map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" "),
    x1: p1.x,
    y1: p1.y,
    x2: p2.x,
    y2: p2.y,
    startAngle,
    endAngle,
    mid,
    segments,
  };
}

export function getArrowGeometry(arrow: CanvasElement, itemsMap: Map<string, CanvasElement>): ArrowGeometry | null {
  const from = arrow.from ? itemsMap.get(arrow.from) : undefined;
  const to = arrow.to ? itemsMap.get(arrow.to) : undefined;
  if (!from || !to) return null;

  const auto = autoPorts(from, to);
  const fp = arrow.fromPort ?? auto.fromPort;
  const tp = arrow.toPort ?? auto.toPort;
  const p1 = getPortPoint(from, fp);
  const p2 = getPortPoint(to, tp);
  const route: ArrowRoute = arrow.route ?? "ortho";

  return buildConnectorGeometry(p1, p2, fp, tp, route);
}

export function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function distToArrow(px: number, py: number, geom: ArrowGeometry): number {
  let min = Infinity;
  for (const [a, b] of geom.segments) {
    min = Math.min(min, pointToSegmentDist(px, py, a.x, a.y, b.x, b.y));
  }
  return min;
}

export function formatCanvasTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `更新于 ${y}-${mo}-${da} ${h}:${mi}`;
}
