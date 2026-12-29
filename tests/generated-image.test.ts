import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatItemView } from "../src/chat/ChatItemView";
import { applyEvent } from "../src/chat/transcript";

const image = { type: "generatedImage", id: "exec-1", src: "data:image/png;base64,iVBORw0KGgo=" } as const;

for (const live of [true, false]) {
  test(`生成图片在${live ? "实时会话" : "历史记录"}中独立显示并去重`, () => {
    const before = applyEvent([], { type: "text", text: "生成中" }, live);
    const items = applyEvent(applyEvent(before, image, live), image, live);
    const result = applyEvent(items, { type: "text", text: "已生成" }, live);
    expect(result.map((v) => v.kind)).toEqual(["assistant", "generatedImage", "assistant"]);
    expect(result[1]).toMatchObject({ src: image.src });
    expect(result[0]).toMatchObject({ streaming: false });
    const html = renderToStaticMarkup(createElement(ChatItemView, { sessionId: "test", item: result[1] }));
    expect(html).toContain(`<img src="${image.src}"`);
    expect(html).toContain('aria-label="查看图片"');
  });
}

test("图片不可用时给出提示", () => {
  expect(applyEvent([], { ...image, src: null }, true)[0]).toMatchObject({ kind: "notice", error: true });
});
