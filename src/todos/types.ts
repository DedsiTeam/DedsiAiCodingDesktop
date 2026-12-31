import type { TodoItemRecord } from "../backend";

export type TodoItem = TodoItemRecord;
export type TodoPriority = 0 | 1 | 2;
export type TodoStatus = 0 | 1 | 2;
export type TodoFilter = "pending" | "all" | "in_progress" | "todo" | "done";

export const PRIORITY_LABEL: Record<TodoPriority, string> = {
  0: "低",
  1: "普通",
  2: "高",
};

export const STATUS_LABEL: Record<TodoStatus, string> = {
  0: "待处理",
  1: "进行中",
  2: "已完成",
};

export function isOverdue(item: TodoItem): boolean {
  if (item.status === 2 || !item.dueDate) return false;
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  return item.dueDate < `${y}-${m}-${d}`;
}

export function formatDueDate(dueDate: string | null): string {
  if (!dueDate) return "";
  return dueDate;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("zh-CN", { hour12: false });
}

export function extractPreview(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > 200 ? `${clean.slice(0, 200)}…` : clean;
}

/** Extract inline data-URL or safe image src from saved HTML content. */
export function extractImages(html: string): string[] {
  if (!html || !html.includes("<img")) return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const imgs: string[] = [];
  doc.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") ?? "";
    if (src.startsWith("data:image/")) imgs.push(src);
  });
  return imgs;
}

const ALLOWED_TAGS = new Set([
  "B",
  "STRONG",
  "I",
  "EM",
  "U",
  "S",
  "STRIKE",
  "DEL",
  "BR",
  "P",
  "DIV",
  "SPAN",
  "UL",
  "OL",
  "LI",
  "IMG",
  "BLOCKQUOTE",
  "CODE",
  "PRE",
]);

/** Basic DOM sanitizer so stored HTML is safe to render. */
export function sanitizeTodoHtml(raw: string): string {
  if (!raw.trim()) return "";
  const doc = new DOMParser().parseFromString(raw, "text/html");

  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as HTMLElement;
        if (!ALLOWED_TAGS.has(el.tagName)) {
          if (el.tagName === "SCRIPT" || el.tagName === "STYLE") {
            el.remove();
            continue;
          }
          // Unwrap disallowed tags while keeping children
          const frag = doc.createDocumentFragment();
          while (el.firstChild) frag.appendChild(el.firstChild);
          el.replaceWith(frag);
          walk(node);
          return;
        }
        // Strip unsafe attributes
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (el.tagName === "IMG" && name === "src") {
            if (!attr.value.startsWith("data:image/")) {
              el.removeAttribute(attr.name);
            }
            continue;
          }
          if (el.tagName === "IMG" && name === "alt") continue;
          el.removeAttribute(attr.name);
        }
        walk(el);
      }
    }
  };

  walk(doc.body);
  return doc.body.innerHTML;
}

export function htmlToPlainText(html: string): string {
  if (!html.trim()) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/\r\n/g, "\n").trim();
}
