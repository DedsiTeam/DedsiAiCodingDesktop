import type { TodoItemRecord } from "../backend";
import { PRIORITY_LABEL, STATUS_LABEL, extractImages } from "../todos/types";

const WHITESPACE = /\s/;

export interface TodoMentionToken {
  start: number;
  end: number;
  query: string;
}

/** # token at the caret: start of text or after whitespace, with no spaces inside. */
export function parseTodoMention(text: string, caret: number): TodoMentionToken | null {
  if (caret < 1 || caret > text.length) return null;

  let hash = -1;
  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "#") {
      hash = i;
      break;
    }
    if (WHITESPACE.test(ch)) return null;
  }
  if (hash < 0) return null;
  if (hash > 0 && !WHITESPACE.test(text[hash - 1])) return null;

  let end = hash + 1;
  while (end < text.length && !WHITESPACE.test(text[end])) end++;
  if (caret < hash + 1 || caret > end) return null;

  const query = text.slice(hash + 1, caret);
  if (WHITESPACE.test(query)) return null;
  return { start: hash, end, query };
}

export function removeTodoMention(text: string, token: TodoMentionToken): { text: string; caret: number } {
  const before = text.slice(0, token.start);
  const after = text.slice(token.end).replace(/^[ \t]+/, "");
  const next = `${before}${after}`;
  return { text: next, caret: before.length };
}

const STATUS_ORDER: Record<number, number> = { 1: 0, 0: 1, 2: 2 };

export function sortAndFilterTodos(todos: TodoItemRecord[], query: string): TodoItemRecord[] {
  const needle = query.trim().toLowerCase();
  const filtered = needle
    ? todos.filter((t) => `${t.title}\n${t.contentText}\n${t.id}`.toLowerCase().includes(needle))
    : todos;

  return [...filtered].sort((a, b) => {
    const sa = STATUS_ORDER[a.status] ?? 1;
    const sb = STATUS_ORDER[b.status] ?? 1;
    if (sa !== sb) return sa - sb;
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.id.localeCompare(a.id);
  });
}

export function buildTodoPayload(
  userText: string,
  attachedTodos: TodoItemRecord[],
  userImages: string[],
): { text: string; images: string[] } {
  if (attachedTodos.length === 0) {
    return { text: userText.trim(), images: userImages };
  }

  const blocks = attachedTodos.map((todo) => {
    const meta = [
      `ID: ${todo.id}`,
      `状态: ${STATUS_LABEL[todo.status]}`,
      `优先级: ${PRIORITY_LABEL[todo.priority]}`,
      todo.dueDate ? `截止: ${todo.dueDate}` : null,
    ]
      .filter(Boolean)
      .join(" | ");
    const body = todo.contentText.trim();
    return body ? `### ${todo.title}\n- ${meta}\n\n${body}` : `### ${todo.title}\n- ${meta}`;
  });

  const todoSection = `[引用待办]\n${blocks.join("\n\n")}`;
  const trimmed = userText.trim();
  const finalText = trimmed ? `${todoSection}\n\n---\n\n${trimmed}` : todoSection;

  const seen = new Set(userImages);
  const mergedImages = [...userImages];
  for (const todo of attachedTodos) {
    for (const src of extractImages(todo.contentHtml)) {
      if (!seen.has(src)) {
        seen.add(src);
        mergedImages.push(src);
      }
    }
  }

  return { text: finalText, images: mergedImages };
}
