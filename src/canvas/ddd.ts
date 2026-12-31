import { createElementId, type CanvasElement } from "./types";

export interface DddNodeDef {
  key: string;
  label: string;
  shortLabel: string;
  badgeText: string;
  badgeGlyph: string;
  accentHex: string;
  headerBgHex: string;
  badgeBgHex: string;
  borderHex: string;
  dividerHex: string;
  width: number;
  height: number;
  defaultText: string;
  isArray?: boolean;
}

export const DDD_DEFS: DddNodeDef[] = [
  {
    key: "aggregate_root",
    label: "聚合根",
    shortLabel: "聚合根",
    badgeText: "聚合根",
    badgeGlyph: "★",
    accentHex: "#6D4CE6",
    headerBgHex: "#F5F1FF",
    badgeBgHex: "#EAE2FF",
    borderHex: "#9F87F5",
    dividerHex: "#E5DCFB",
    width: 292,
    height: 218,
    defaultText:
      "Order 订单\n+ Id: Guid // 订单ID\n+ Status: enum // 订单状态\n+ TotalAmount: decimal // 订单总额\n---\n+ Place() // 提交订单\n+ Cancel() // 取消订单",
  },
  {
    key: "entity_single",
    label: "子实体（单个）",
    shortLabel: "子实体 · 1:1",
    badgeText: "子实体 · 1:1",
    badgeGlyph: "◆",
    accentHex: "#2563EB",
    headerBgHex: "#F0F6FF",
    badgeBgHex: "#DBEAFE",
    borderHex: "#7CB1F8",
    dividerHex: "#D8E7FE",
    width: 276,
    height: 168,
    defaultText:
      "ShippingAddress 收货地址\n+ Id: Guid // 地址ID\n+ Receiver: string // 收货人\n+ Detail: string // 详细地址",
  },
  {
    key: "entity_array",
    label: "子实体（数组）",
    shortLabel: "子实体[] · 1:N",
    badgeText: "子实体[] · 1:N",
    badgeGlyph: "❖",
    accentHex: "#0D9488",
    headerBgHex: "#EFFCF9",
    badgeBgHex: "#CCFBF1",
    borderHex: "#5AD3C5",
    dividerHex: "#D1F5EE",
    width: 280,
    height: 188,
    defaultText:
      "OrderItem[] 订单项\n+ Id: Guid // 明细ID\n+ ProductId: Guid // 商品ID\n+ Quantity: int // 购买数量\n+ UnitPrice: decimal // 商品单价",
    isArray: true,
  },
  {
    key: "domain_event",
    label: "领域事件",
    shortLabel: "领域事件",
    badgeText: "领域事件",
    badgeGlyph: "⚡",
    accentHex: "#D97706",
    headerBgHex: "#FFF8EB",
    badgeBgHex: "#FEF3C7",
    borderHex: "#F4B459",
    dividerHex: "#FBE5BA",
    width: 292,
    height: 168,
    defaultText:
      "OrderPlacedEvent\n+ OrderId: Guid // 订单ID\n+ OccurredAt: DateTime // 发生时间\n+ TotalAmount: decimal // 订单总额",
  },
  {
    key: "event_handler",
    label: "领域事件处理器",
    shortLabel: "事件处理器",
    badgeText: "事件处理器",
    badgeGlyph: "⚙",
    accentHex: "#15803D",
    headerBgHex: "#EFFBF3",
    badgeBgHex: "#DCFCE7",
    borderHex: "#6AD392",
    dividerHex: "#D2F4DF",
    width: 310,
    height: 178,
    defaultText:
      "OrderPlacedEventHandler\n+ Handle(OrderPlacedEvent) // 处理下单事件\n---\n+ DeductInventory() // 扣减商品库存\n+ SendNotification() // 发送下单通知",
  },
];

const DDD_MAP = new Map(DDD_DEFS.map((d) => [d.key, d]));

export function resolveDdd(item: CanvasElement): DddNodeDef {
  if (item.shapeType && DDD_MAP.has(item.shapeType)) {
    return DDD_MAP.get(item.shapeType)!;
  }
  return DDD_DEFS[0];
}

export function parseDddText(raw: string | undefined, fallbackTitle: string): { title: string; lines: string[] } {
  if (!raw?.trim()) return { title: fallbackTitle, lines: [] };
  const parts = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const title = parts[0]?.trim() || fallbackTitle;
  return { title, lines: parts.slice(1) };
}

/** Generate a complete DDD aggregate + entities + domain event + handler diagram. */
export function buildCompleteDddModel(centerX: number, centerY: number, baseZ: number, bottomZ: number): CanvasElement[] {
  const ox = Math.round(centerX - 480);
  const oy = Math.round(centerY - 260);

  const boundaryId = createElementId();
  const aggId = createElementId();
  const singleId = createElementId();
  const arrayId = createElementId();
  const eventId = createElementId();
  const handlerId = createElementId();

  const aggDef = DDD_MAP.get("aggregate_root")!;
  const singleDef = DDD_MAP.get("entity_single")!;
  const arrayDef = DDD_MAP.get("entity_array")!;
  const eventDef = DDD_MAP.get("domain_event")!;
  const handlerDef = DDD_MAP.get("event_handler")!;

  const boundary: CanvasElement = {
    id: boundaryId,
    kind: "container",
    shapeType: "ddd_aggregate",
    x: ox,
    y: oy,
    width: 660,
    height: 500,
    text: "聚合边界 · OrderAggregate",
    color: 0,
    fillHex: "rgba(109, 76, 230, 0.03)",
    borderHex: "#9F87F5",
    dashed: true,
    zIndex: bottomZ,
  };

  const agg: CanvasElement = {
    id: aggId,
    kind: "ddd",
    shapeType: aggDef.key,
    x: ox + 32,
    y: oy + 140,
    width: aggDef.width,
    height: aggDef.height,
    text: aggDef.defaultText,
    color: 0,
    fillHex: "#FFFFFF",
    borderHex: aggDef.borderHex,
    zIndex: baseZ + 1,
  };

  const single: CanvasElement = {
    id: singleId,
    kind: "ddd",
    shapeType: singleDef.key,
    x: ox + 360,
    y: oy + 62,
    width: singleDef.width,
    height: singleDef.height,
    text: singleDef.defaultText,
    color: 0,
    fillHex: "#FFFFFF",
    borderHex: singleDef.borderHex,
    zIndex: baseZ + 2,
  };

  const arr: CanvasElement = {
    id: arrayId,
    kind: "ddd",
    shapeType: arrayDef.key,
    x: ox + 360,
    y: oy + 266,
    width: arrayDef.width,
    height: arrayDef.height,
    text: arrayDef.defaultText,
    color: 0,
    fillHex: "#FFFFFF",
    borderHex: arrayDef.borderHex,
    zIndex: baseZ + 3,
  };

  const evt: CanvasElement = {
    id: eventId,
    kind: "ddd",
    shapeType: eventDef.key,
    x: ox + 720,
    y: oy + 76,
    width: eventDef.width,
    height: eventDef.height,
    text: eventDef.defaultText,
    color: 0,
    fillHex: "#FFFFFF",
    borderHex: eventDef.borderHex,
    zIndex: baseZ + 4,
  };

  const handler: CanvasElement = {
    id: handlerId,
    kind: "ddd",
    shapeType: handlerDef.key,
    x: ox + 720,
    y: oy + 296,
    width: handlerDef.width,
    height: handlerDef.height,
    text: handlerDef.defaultText,
    color: 0,
    fillHex: "#FFFFFF",
    borderHex: handlerDef.borderHex,
    zIndex: baseZ + 5,
  };

  const makeArrow = (from: string, to: string, color: string, animated = false, dashed = false): CanvasElement => ({
    id: createElementId(),
    kind: "arrow",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    text: "",
    color: 0,
    from,
    to,
    borderHex: color,
    strokeWidth: 2,
    dashed,
    animated,
    zIndex: baseZ + 6,
  });

  return [
    boundary,
    agg,
    single,
    arr,
    evt,
    handler,
    makeArrow(aggId, singleId, "#2563EB"),
    makeArrow(aggId, arrayId, "#0D9488"),
    makeArrow(aggId, eventId, "#D97706", true, true),
    makeArrow(eventId, handlerId, "#15803D", true, true),
  ];
}
