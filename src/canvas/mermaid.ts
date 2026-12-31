import { resolveDdd, parseDddText } from "./ddd";
import { resolveShape } from "./shapes";
import { createElementId, type CanvasElement } from "./types";

function cleanLabel(raw: string): string {
  return (raw || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("<br/>")
    .replace(/"/g, "'");
}

function nodeMermaidDecl(varId: string, el: CanvasElement): string {
  let label = cleanLabel(el.text);
  if (el.kind === "ddd") {
    const def = resolveDdd(el);
    const parsed = parseDddText(el.text, def.label);
    const summary = parsed.lines.filter((l) => l.trim() && l.trim() !== "---").slice(0, 3);
    label = cleanLabel([`${def.badgeText}: ${parsed.title}`, ...summary].join("\n"));
  } else if (el.kind === "todo") {
    label = cleanLabel(`${el.todoTitle || el.text || "待办"} (${el.todoStatusLabel || "待处理"})`);
  }
  if (!label) label = varId;

  const shapeKey = el.kind === "note" || el.kind === "text" || el.kind === "todo" || el.kind === "ddd" ? "rect" : resolveShape(el).key;
  switch (shapeKey) {
    case "diamond":
      return `${varId}{"${label}"}`;
    case "ellipse":
      return `${varId}(("${label}"))`;
    case "pill":
      return `${varId}(["${label}"])`;
    case "cylinder":
      return `${varId}[("${label}")]`;
    case "hexagon":
      return `${varId}{{"${label}"}}`;
    case "parallelogram":
      return `${varId}[/"${label}"/]`;
    case "subprocess":
      return `${varId}[["${label}"]]`;
    case "rounded_rect":
      return `${varId}("${label}")`;
    default:
      return `${varId}["${label}"]`;
  }
}

/** Export canvas elements (all or selected subset) into Mermaid flowchart syntax. */
export function exportCanvasToMermaid(items: CanvasElement[]): string {
  const nodes = items.filter((i) => i.kind !== "arrow" && i.kind !== "container" && i.kind !== "image");
  const containers = items.filter((i) => i.kind === "container");
  const arrows = items.filter((i) => i.kind === "arrow");

  if (nodes.length === 0 && containers.length === 0) {
    return "flowchart TD\n  %% 画布暂无可导出的节点";
  }

  // Detect predominant layout direction (LR vs TD) from bounding box aspect ratio
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  const direction = maxX - minX > (maxY - minY) * 1.35 ? "LR" : "TD";

  const idMap = new Map<string, string>();
  nodes.forEach((n, idx) => idMap.set(n.id, `N${idx + 1}`));

  // Assign nodes whose center falls inside a container to the smallest enclosing container
  const containerChildren = new Map<string, CanvasElement[]>();
  const assigned = new Set<string>();
  const sortedContainers = [...containers].sort((a, b) => a.width * a.height - b.width * b.height);

  for (const node of nodes) {
    const cx = node.x + node.width / 2;
    const cy = node.y + node.height / 2;
    const host = sortedContainers.find(
      (c) => cx >= c.x && cx <= c.x + c.width && cy >= c.y && cy <= c.y + c.height,
    );
    if (host) {
      const list = containerChildren.get(host.id) ?? [];
      list.push(node);
      containerChildren.set(host.id, list);
      assigned.add(node.id);
    }
  }

  const lines: string[] = [`flowchart ${direction}`];

  // Emit subgraphs
  containers.forEach((c, idx) => {
    const kids = containerChildren.get(c.id);
    if (!kids?.length) return;
    const sgId = `SG${idx + 1}`;
    const title = cleanLabel(c.text || `容器 ${idx + 1}`);
    lines.push(`  subgraph ${sgId} ["${title}"]`);
    for (const k of kids) {
      lines.push(`    ${nodeMermaidDecl(idMap.get(k.id)!, k)}`);
    }
    lines.push("  end");
  });

  // Emit standalone nodes
  for (const n of nodes) {
    if (assigned.has(n.id)) continue;
    lines.push(`  ${nodeMermaidDecl(idMap.get(n.id)!, n)}`);
  }

  // Emit edges
  for (const arrow of arrows) {
    const fromId = arrow.from ? idMap.get(arrow.from) : undefined;
    const toId = arrow.to ? idMap.get(arrow.to) : undefined;
    if (!fromId || !toId) continue;
    const op = arrow.bidirectional ? "<-->" : arrow.dashed || arrow.animated ? "-.->" : "-->";
    const lbl = cleanLabel(arrow.text || "");
    if (lbl) {
      lines.push(`  ${fromId} ${op}|"${lbl}"| ${toId}`);
    } else {
      lines.push(`  ${fromId} ${op} ${toId}`);
    }
  }

  return lines.join("\n");
}

interface ParsedNode {
  key: string;
  label: string;
  shapeType: string;
  kind: CanvasElement["kind"];
  subgraphId: string | null;
}

interface ParsedEdge {
  from: string;
  to: string;
  label: string;
  dashed: boolean;
  bidirectional: boolean;
}

function parseNodeToken(raw: string): { key: string; label?: string; shapeType?: string; kind?: CanvasElement["kind"] } | null {
  const s = raw.trim();
  if (!s) return null;
  const patterns: { re: RegExp; shapeType: string; kind: CanvasElement["kind"] }[] = [
    { re: /^([A-Za-z0-9_\-]+)\s*\(\((.+)\)\)$/, shapeType: "ellipse", kind: "ellipse" },
    { re: /^([A-Za-z0-9_\-]+)\s*\(\[(.+)\]\)$/, shapeType: "pill", kind: "rectangle" },
    { re: /^([A-Za-z0-9_\-]+)\s*\[\((.+)\)\]$/, shapeType: "cylinder", kind: "rectangle" },
    { re: /^([A-Za-z0-9_\-]+)\s*\{\{(.+)\}\}$/, shapeType: "hexagon", kind: "rectangle" },
    { re: /^([A-Za-z0-9_\-]+)\s*\[\[(.+)\]\]$/, shapeType: "subprocess", kind: "rectangle" },
    { re: /^([A-Za-z0-9_\-]+)\s*\[\/(.+)\/\]$/, shapeType: "parallelogram", kind: "rectangle" },
    { re: /^([A-Za-z0-9_\-]+)\s*\{(.+)\}$/, shapeType: "diamond", kind: "diamond" },
    { re: /^([A-Za-z0-9_\-]+)\s*\((.+)\)$/, shapeType: "rounded_rect", kind: "rectangle" },
    { re: /^([A-Za-z0-9_\-]+)\s*\[(.+)\]$/, shapeType: "rect", kind: "rectangle" },
  ];
  for (const { re, shapeType, kind } of patterns) {
    const m = re.exec(s);
    if (m) {
      const lbl = m[2].trim().replace(/^"(.*)"$/, "$1").replace(/<br\s*\/?>/gi, "\n");
      return { key: m[1], label: lbl, shapeType, kind };
    }
  }
  if (/^[A-Za-z0-9_\-]+$/.test(s)) {
    return { key: s };
  }
  return null;
}

/** Parse Mermaid flowchart/graph text into auto-laid-out CanvasElements. */
export function parseMermaidToCanvas(
  source: string,
  originX: number,
  originY: number,
  baseZ: number,
  bottomZ: number,
): CanvasElement[] {
  const rawLines = source
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("%%"));

  let direction: "TD" | "LR" = "TD";
  const nodes = new Map<string, ParsedNode>();
  const edges: ParsedEdge[] = [];
  const subgraphs = new Map<string, { id: string; title: string; nodes: string[] }>();
  const sgStack: string[] = [];

  const ensureNode = (token: { key: string; label?: string; shapeType?: string; kind?: CanvasElement["kind"] }) => {
    const curSg = sgStack.length > 0 ? sgStack[sgStack.length - 1] : null;
    const existing = nodes.get(token.key);
    if (existing) {
      if (token.label) existing.label = token.label;
      if (token.shapeType) existing.shapeType = token.shapeType;
      if (token.kind) existing.kind = token.kind;
      if (!existing.subgraphId && curSg) {
        existing.subgraphId = curSg;
        subgraphs.get(curSg)?.nodes.push(token.key);
      }
      return;
    }
    nodes.set(token.key, {
      key: token.key,
      label: token.label ?? token.key,
      shapeType: token.shapeType ?? "rounded_rect",
      kind: token.kind ?? "rectangle",
      subgraphId: curSg,
    });
    if (curSg) subgraphs.get(curSg)?.nodes.push(token.key);
  };

  for (const line of rawLines) {
    const header = /^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)/i.exec(line);
    if (header) {
      const dir = header[1].toUpperCase();
      direction = dir === "LR" || dir === "RL" ? "LR" : "TD";
      continue;
    }
    const sgMatch = /^subgraph\s+([A-Za-z0-9_\-]+)?\s*(?:\["?([^"\]]+)"?\]|"([^"]+)"|(.+))?$/i.exec(line);
    if (sgMatch && /^subgraph\b/i.test(line)) {
      const sgId = sgMatch[1] || `sg_${subgraphs.size + 1}`;
      const title = (sgMatch[2] || sgMatch[3] || sgMatch[4] || sgId).trim().replace(/^"(.*)"$/, "$1");
      subgraphs.set(sgId, { id: sgId, title, nodes: [] });
      sgStack.push(sgId);
      continue;
    }
    if (/^end$/i.test(line)) {
      sgStack.pop();
      continue;
    }
    if (/^(?:style|classDef|class|linkStyle|click)\b/i.test(line)) {
      continue;
    }

    // Try edge parsing: LHS <arrow> [|label|] RHS
    const edgeRe = /^(.+?)\s*(<-->|-\.->|==>|--\s*([^-\n]+?)\s*-->|-->)\s*(?:\|([^|]+)\|)?\s*(.+)$/;
    const em = edgeRe.exec(line);
    if (em) {
      const lhs = parseNodeToken(em[1]);
      const rhs = parseNodeToken(em[5]);
      if (lhs && rhs) {
        ensureNode(lhs);
        ensureNode(rhs);
        const op = em[2];
        const lbl = (em[4] || em[3] || "").trim().replace(/^"(.*)"$/, "$1");
        edges.push({
          from: lhs.key,
          to: rhs.key,
          label: lbl,
          dashed: op.includes("."),
          bidirectional: op === "<-->",
        });
        continue;
      }
    }

    // Standalone node declaration
    const solo = parseNodeToken(line);
    if (solo) ensureNode(solo);
  }

  if (nodes.size === 0) return [];

  // Topological BFS layering
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const k of nodes.keys()) {
    inDeg.set(k, 0);
    adj.set(k, []);
  }
  for (const e of edges) {
    if (e.from !== e.to && adj.has(e.from) && inDeg.has(e.to)) {
      adj.get(e.from)!.push(e.to);
      inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
    }
  }

  const layerOf = new Map<string, number>();
  const queue: string[] = [];
  for (const [k, deg] of inDeg.entries()) {
    if (deg === 0) {
      layerOf.set(k, 0);
      queue.push(k);
    }
  }
  if (queue.length === 0) {
    const first = nodes.keys().next().value!;
    layerOf.set(first, 0);
    queue.push(first);
  }
  while (queue.length > 0) {
    const u = queue.shift()!;
    const lu = layerOf.get(u) ?? 0;
    for (const v of adj.get(u) ?? []) {
      const nextL = lu + 1;
      if ((layerOf.get(v) ?? -1) < nextL && nextL <= nodes.size) {
        layerOf.set(v, nextL);
        queue.push(v);
      }
    }
  }
  for (const k of nodes.keys()) {
    if (!layerOf.has(k)) layerOf.set(k, 0);
  }

  const layers = new Map<number, ParsedNode[]>();
  for (const node of nodes.values()) {
    const l = layerOf.get(node.key) ?? 0;
    const list = layers.get(l) ?? [];
    list.push(node);
    layers.set(l, list);
  }

  const nodeW = 176;
  const nodeH = 74;
  const gapX = direction === "LR" ? 250 : 220;
  const gapY = direction === "LR" ? 120 : 136;

  const idByKey = new Map<string, string>();
  const createdNodes: CanvasElement[] = [];
  let z = baseZ;

  const sortedLayerNums = Array.from(layers.keys()).sort((a, b) => a - b);
  for (const l of sortedLayerNums) {
    const list = layers.get(l)!;
    const offset = -((list.length - 1) / 2);
    list.forEach((n, idx) => {
      const x =
        direction === "LR"
          ? Math.round(originX + l * gapX)
          : Math.round(originX + (idx + offset) * gapX - nodeW / 2);
      const y =
        direction === "LR"
          ? Math.round(originY + (idx + offset) * gapY - nodeH / 2)
          : Math.round(originY + l * gapY);
      const id = createElementId();
      idByKey.set(n.key, id);
      createdNodes.push({
        id,
        kind: n.kind,
        shapeType: n.shapeType,
        x,
        y,
        width: n.shapeType === "cylinder" ? 136 : nodeW,
        height: n.shapeType === "diamond" ? 96 : n.shapeType === "cylinder" ? 116 : nodeH,
        text: n.label,
        color: 0,
        fillHex: "#FFFFFF",
        borderHex: "#333333",
        zIndex: z++,
      });
    });
  }

  // Wrap subgraphs in container elements
  const nodeById = new Map(createdNodes.map((n) => [n.id, n]));
  const containers: CanvasElement[] = [];
  let cz = bottomZ;
  for (const sg of subgraphs.values()) {
    const kids = sg.nodes.map((k) => idByKey.get(k)).filter(Boolean).map((id) => nodeById.get(id!)!).filter(Boolean);
    if (kids.length === 0) continue;
    const minX = Math.min(...kids.map((k) => k.x)) - 28;
    const minY = Math.min(...kids.map((k) => k.y)) - 44;
    const maxX = Math.max(...kids.map((k) => k.x + k.width)) + 28;
    const maxY = Math.max(...kids.map((k) => k.y + k.height)) + 28;
    containers.push({
      id: createElementId(),
      kind: "container",
      shapeType: "section",
      x: minX,
      y: minY,
      width: Math.max(240, maxX - minX),
      height: Math.max(160, maxY - minY),
      text: sg.title,
      color: 0,
      fillHex: "#FAFAFA",
      borderHex: "#D0D0D0",
      dashed: true,
      zIndex: cz--,
    });
  }

  // Create arrows
  const createdArrows: CanvasElement[] = [];
  for (const e of edges) {
    const fromId = idByKey.get(e.from);
    const toId = idByKey.get(e.to);
    if (!fromId || !toId) continue;
    createdArrows.push({
      id: createElementId(),
      kind: "arrow",
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      text: e.label,
      color: 0,
      from: fromId,
      to: toId,
      route: "ortho",
      borderHex: "#424242",
      strokeWidth: 2,
      dashed: e.dashed,
      bidirectional: e.bidirectional,
      zIndex: z++,
    });
  }

  return [...containers, ...createdNodes, ...createdArrows];
}

export const MERMAID_EXAMPLES: { name: string; code: string }[] = [
  {
    name: "订单流转流程",
    code: `flowchart TD
  A([用户下单]) --> B[校验库存与优惠]
  B --> C{库存充足?}
  C -->|是| D[创建订单]
  C -->|否| E([提示库存不足])
  D --> F[(写入订单库)]
  D -.->|领域事件| G[扣减库存与发通知]`,
  },
  {
    name: "微服务分层架构",
    code: `flowchart LR
  subgraph Client ["接入层"]
    Web[Web 客户端]
    App[桌面端]
  end
  subgraph Core ["业务服务层"]
    GW[API 网关]
    Order[订单服务]
    Pay[支付服务]
  end
  subgraph Data ["存储层"]
    DB[(PostgreSQL)]
    Cache[(Redis)]
  end
  Web --> GW
  App --> GW
  GW --> Order
  GW --> Pay
  Order --> DB
  Order -.-> Cache
  Pay --> DB`,
  },
];
