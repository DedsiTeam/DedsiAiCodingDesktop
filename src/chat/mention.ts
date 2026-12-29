const WHITESPACE = /\s/;

export interface MentionToken {
  start: number;
  end: number;
  query: string;
}

/** @ token at the caret: start of text or after whitespace, and no spaces in the token. */
export function parseMention(text: string, caret: number): MentionToken | null {
  if (caret < 1 || caret > text.length) return null;

  let at = -1;
  for (let i = caret - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === "@") {
      at = i;
      break;
    }
    if (WHITESPACE.test(ch)) return null;
  }
  if (at < 0) return null;
  if (at > 0 && !WHITESPACE.test(text[at - 1])) return null;

  let end = at + 1;
  while (end < text.length && !WHITESPACE.test(text[end])) end++;
  if (caret < at + 1 || caret > end) return null;

  const query = text.slice(at + 1, caret);
  if (WHITESPACE.test(query)) return null;
  return { start: at, end, query };
}

export function applyMention(text: string, token: MentionToken, path: string): { text: string; caret: number } {
  const normalized = path.replace(/\\/g, "/");
  const insert = `${normalized.includes("/") ? normalized : `./${normalized}`} `;
  return {
    text: `${text.slice(0, token.start)}${insert}${text.slice(token.end)}`,
    caret: token.start + insert.length,
  };
}

export function mentionParts(path: string): { name: string; dir: string } {
  const normalized = path.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  if (slash < 0) return { name: normalized, dir: "" };
  return { name: normalized.slice(slash + 1), dir: normalized.slice(0, slash) };
}
