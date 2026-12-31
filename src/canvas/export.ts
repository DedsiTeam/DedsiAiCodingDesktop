import { resolveContainer } from "./containers";
import { parseDddText, resolveDdd } from "./ddd";
import { buildShapeSvgPath, resolveShape } from "./shapes";
import { getArrowGeometry, resolveColors, type CanvasElement } from "./types";

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getBounds(items: CanvasElement[]) {
  const nodes = items.filter((i) => i.kind !== "arrow");
  if (nodes.length === 0) return { minX: 0, minY: 0, width: 800, height: 600 };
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
  const pad = 48;
  return {
    minX: minX - pad,
    minY: minY - pad,
    width: Math.max(200, maxX - minX + pad * 2),
    height: Math.max(200, maxY - minY + pad * 2),
  };
}

function renderMultilineSvgText(
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  fontSize: number,
  bold: boolean,
  align: "left" | "center" | "right",
  vAlign: "top" | "center" | "bottom",
): string {
  const lines = (text || "").replace(/\r\n/g, "\n").split("\n");
  const lineH = fontSize * 1.45;
  const totalH = lines.length * lineH;
  const anchor = align === "left" ? "start" : align === "right" ? "end" : "middle";
  const tx = align === "left" ? x + 10 : align === "right" ? x + w - 10 : x + w / 2;
  let startY = y + fontSize + 10;
  if (vAlign === "center") startY = y + (h - totalH) / 2 + fontSize;
  else if (vAlign === "bottom") startY = y + h - totalH + fontSize - 8;

  return lines
    .map(
      (line, idx) =>
        `<text x="${tx.toFixed(1)}" y="${(startY + idx * lineH).toFixed(1)}" fill="${esc(color)}" font-size="${fontSize}" font-weight="${bold ? 700 : 400}" text-anchor="${anchor}" font-family="'Segoe UI', 'Microsoft YaHei UI', system-ui, sans-serif">${esc(line)}</text>`,
    )
    .join("");
}

/** Build a standalone SVG string of all canvas items. */
export function buildCanvasSvg(items: CanvasElement[], animated = false): { svg: string; width: number; height: number } {
  const bounds = getBounds(items);
  const itemsMap = new Map(items.map((i) => [i.id, i]));
  const ordered = [...items].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const nodes = ordered.filter((i) => i.kind !== "arrow");
  const arrows = ordered.filter((i) => i.kind === "arrow");

  const parts: string[] = [];

  for (const el of nodes) {
    const ox = el.x - bounds.minX;
    const oy = el.y - bounds.minY;
    const colors = resolveColors(el);
    const fs = el.fontSize ?? 13;
    const bold = Boolean(el.bold);
    const align = el.textAlign ?? (el.kind === "note" || el.kind === "text" ? "left" : "center");
    const vAlign = el.textVAlign ?? (el.kind === "note" || el.kind === "text" ? "top" : "center");

    if (el.kind === "container") {
      const def = resolveContainer(el);
      const fill = el.fillHex ?? def.fillHex;
      const border = el.borderHex ?? def.borderHex;
      const dash = el.dashed || def.key === "ddd_aggregate" ? ` stroke-dasharray="6 4"` : "";
      parts.push(
        `<g transform="translate(${ox.toFixed(1)},${oy.toFixed(1)})">`,
        `<rect width="${el.width}" height="${el.height}" fill="${esc(fill)}" stroke="${esc(border)}" stroke-width="1.5"${dash}/>`,
        `<rect x="0" y="0" width="${el.width}" height="28" fill="rgba(0,0,0,0.03)"/>`,
        `<text x="10" y="19" fill="#424242" font-size="12" font-weight="600" font-family="system-ui, sans-serif">${esc(el.text || def.defaultTitle)}</text>`,
        `</g>`,
      );
      continue;
    }

    if (el.kind === "ddd") {
      const def = resolveDdd(el);
      const parsed = parseDddText(el.text, def.label);
      const border = el.borderHex ?? def.borderHex;
      parts.push(
        `<g transform="translate(${ox.toFixed(1)},${oy.toFixed(1)})">`,
        `<rect width="${el.width}" height="${el.height}" fill="#FFFFFF" stroke="${esc(border)}" stroke-width="1.5"/>`,
        `<rect width="${el.width}" height="38" fill="${esc(def.headerBgHex)}"/>`,
        `<line x1="0" y1="38" x2="${el.width}" y2="38" stroke="${esc(def.dividerHex)}" stroke-width="1"/>`,
        `<text x="10" y="24" fill="${esc(def.accentHex)}" font-size="13" font-weight="700" font-family="system-ui, sans-serif">${esc(def.badgeGlyph)} ${esc(parsed.title)}</text>`,
        ...parsed.lines.map((line, i) => {
          const ly = 58 + i * 18;
          if (line.trim() === "---") {
            return `<line x1="10" y1="${ly - 5}" x2="${el.width - 10}" y2="${ly - 5}" stroke="${esc(def.dividerHex)}" stroke-width="1" stroke-dasharray="4 3"/>`;
          }
          return `<text x="10" y="${ly}" fill="#333333" font-size="11.5" font-family="Consolas, monospace">${esc(line)}</text>`;
        }),
        `</g>`,
      );
      continue;
    }

    if (el.kind === "todo") {
      parts.push(
        `<g transform="translate(${ox.toFixed(1)},${oy.toFixed(1)})">`,
        `<rect width="${el.width}" height="${el.height}" fill="#FFFFFF" stroke="#FF6700" stroke-width="1.5"/>`,
        `<rect width="4" height="${el.height}" fill="#FF6700"/>`,
        `<text x="14" y="24" fill="#333333" font-size="13" font-weight="600" font-family="system-ui, sans-serif">${esc(el.todoTitle || el.text || "待办")}</text>`,
        `<text x="14" y="44" fill="#757575" font-size="11" font-family="system-ui, sans-serif">${esc([el.todoStatusLabel, el.todoPriorityLabel].filter(Boolean).join(" · "))}</text>`,
        `</g>`,
      );
      continue;
    }

    if (el.kind === "image" && el.imagePath) {
      parts.push(
        `<g transform="translate(${ox.toFixed(1)},${oy.toFixed(1)})">`,
        `<image href="${esc(el.imagePath)}" width="${el.width}" height="${el.height}" preserveAspectRatio="xMidYMid meet"/>`,
        `<rect width="${el.width}" height="${el.height}" fill="none" stroke="${esc(colors.border)}" stroke-width="1"/>`,
        `</g>`,
      );
      continue;
    }

    if (el.kind === "note" || el.kind === "text") {
      parts.push(`<g transform="translate(${ox.toFixed(1)},${oy.toFixed(1)})">`);
      if (el.kind === "note") {
        parts.push(
          `<rect width="${el.width}" height="${el.height}" fill="${esc(colors.fill)}" stroke="${esc(colors.border)}" stroke-width="1.5"/>`,
        );
      }
      parts.push(renderMultilineSvgText(el.text, 0, 0, el.width, el.height, colors.text, fs, bold, align, vAlign));
      parts.push(`</g>`);
      continue;
    }

    // Shapes (rectangle, ellipse, diamond, etc.)
    const shape = resolveShape(el);
    const { main, extra } = buildShapeSvgPath(shape.key, el.width, el.height);
    const sw = el.strokeWidth ?? 1.5;
    const fillAttr = shape.isOpenStroke ? "none" : esc(colors.fill);
    parts.push(
      `<g transform="translate(${ox.toFixed(1)},${oy.toFixed(1)})">`,
      `<path d="${main}" fill="${fillAttr}" stroke="${esc(colors.border)}" stroke-width="${sw}"${el.dashed ? ' stroke-dasharray="6 4"' : ""}/>`,
      extra ? `<path d="${extra}" fill="none" stroke="${esc(colors.border)}" stroke-width="${sw}"/>` : "",
      renderMultilineSvgText(el.text, 0, 0, el.width, el.height, colors.text, fs, bold, align, vAlign),
      `</g>`,
    );
  }

  for (const arrow of arrows) {
    const geom = getArrowGeometry(arrow, itemsMap);
    if (!geom) continue;
    const stroke = resolveColors(arrow).border;
    const sw = arrow.strokeWidth ?? 2;
    const dash = arrow.dashed || arrow.animated ? ' stroke-dasharray="7 5"' : "";
    const animClass = animated && arrow.animated ? ' class="flow-arrow"' : "";
    const headLen = 10;
    const head = (tx: number, ty: number, a: number) => {
      const p1x = tx - headLen * Math.cos(a - Math.PI / 6);
      const p1y = ty - headLen * Math.sin(a - Math.PI / 6);
      const p2x = tx - headLen * Math.cos(a + Math.PI / 6);
      const p2y = ty - headLen * Math.sin(a + Math.PI / 6);
      return `<polygon points="${tx.toFixed(1)},${ty.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" fill="${esc(stroke)}"/>`;
    };
    parts.push(
      `<g transform="translate(${(-bounds.minX).toFixed(1)},${(-bounds.minY).toFixed(1)})">`,
      `<path d="${geom.path}" fill="none" stroke="${esc(stroke)}" stroke-width="${sw}" stroke-linejoin="miter"${dash}${animClass}/>`,
      head(geom.x2, geom.y2, geom.endAngle),
      arrow.bidirectional ? head(geom.x1, geom.y1, geom.startAngle) : "",
      arrow.text?.trim()
        ? `<rect x="${(geom.mid.x - Math.max(24, arrow.text.length * 7 + 12) / 2).toFixed(1)}" y="${(geom.mid.y - 11).toFixed(1)}" width="${Math.max(24, arrow.text.length * 7 + 12)}" height="22" fill="#FFFFFF" stroke="${esc(stroke)}" stroke-width="1"/><text x="${geom.mid.x.toFixed(1)}" y="${(geom.mid.y + 4).toFixed(1)}" fill="#333333" font-size="11.5" text-anchor="middle" font-family="system-ui, sans-serif">${esc(arrow.text.trim())}</text>`
        : "",
      `</g>`,
    );
  }

  const styleBlock = animated
    ? `<style>.flow-arrow{animation:dash-flow 1.1s linear infinite;}@keyframes dash-flow{from{stroke-dashoffset:24;}to{stroke-dashoffset:0;}}</style>`
    : "";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(bounds.width)}" height="${Math.ceil(bounds.height)}" viewBox="0 0 ${Math.ceil(bounds.width)} ${Math.ceil(bounds.height)}">
  ${styleBlock}
  <rect width="100%" height="100%" fill="#F5F5F5"/>
  ${parts.join("\n  ")}
</svg>`;

  return { svg, width: Math.ceil(bounds.width), height: Math.ceil(bounds.height) };
}

/** Rasterize canvas SVG to PNG base64 data URL (2x DPI). */
export async function renderCanvasToPngBase64(items: CanvasElement[]): Promise<string> {
  const { svg, width, height } = buildCanvasSvg(items, false);
  const scale = 2;
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const dataUrl = `data:image/svg+xml;base64,${btoa(binary)}`;

  const img = new Image();
  img.decoding = "sync";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("SVG 渲染失败"));
    img.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.min(8192, width * scale);
  canvas.height = Math.min(8192, height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建绘图上下文");
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.fillStyle = "#F5F5F5";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

/** Build a self-contained interactive HTML document with animated arrows and pan/zoom. */
export function buildAnimatedHtml(items: CanvasElement[], title: string): string {
  const { svg } = buildCanvasSvg(items, true);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${esc(title || "无限画布")}</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #f5f5f5; font-family: system-ui, sans-serif; }
  .bar { position: fixed; top: 12px; left: 12px; z-index: 10; display: flex; gap: 8px; align-items: center; background: #fff; border: 1px solid #e0e0e0; padding: 6px 12px; font-size: 13px; color: #333; }
  .bar button { border: 1px solid #e0e0e0; background: #fafafa; padding: 4px 10px; cursor: pointer; font-size: 12px; }
  .bar button:hover { border-color: #ff6700; color: #ff6700; }
  #stage { width: 100%; height: 100%; cursor: grab; display: flex; align-items: center; justify-content: center; }
  #stage.drag { cursor: grabbing; }
  #wrap { transform-origin: 0 0; }
</style>
</head>
<body>
  <div class="bar">
    <strong>${esc(title || "无限画布")}</strong>
    <button onclick="resetView()">重置视图</button>
  </div>
  <div id="stage"><div id="wrap">${svg}</div></div>
  <script>
    const stage = document.getElementById('stage');
    const wrap = document.getElementById('wrap');
    let x = 0, y = 0, z = 1, dragging = false, sx = 0, sy = 0;
    function apply() { wrap.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')'; }
    function resetView() { x = 0; y = 0; z = 1; apply(); }
    stage.addEventListener('pointerdown', (e) => { dragging = true; sx = e.clientX - x; sy = e.clientY - y; stage.classList.add('drag'); });
    window.addEventListener('pointermove', (e) => { if (!dragging) return; x = e.clientX - sx; y = e.clientY - sy; apply(); });
    window.addEventListener('pointerup', () => { dragging = false; stage.classList.remove('drag'); });
    stage.addEventListener('wheel', (e) => { e.preventDefault(); z = Math.max(0.2, Math.min(4, z * (e.deltaY < 0 ? 1.1 : 0.9))); apply(); }, { passive: false });
  </script>
</body>
</html>`;
}
