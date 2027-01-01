import { expect, test } from "bun:test";
import { DAILY_SUMMARY_PROMPT, fileReferences, messageFilename, messageTitle } from "../src/chat/messageActions";

test("消息标题从第一行有效文本提取，保留正文中的中文与 emoji", () => {
  expect(messageTitle("\n## **订单管理** 🚀\n第二行")).toBe("订单管理 🚀");
  expect(messageTitle("1. 修复查询\n2. 测试")).toBe("修复查询");
  expect(messageTitle("😀".repeat(60))).toBe("😀".repeat(50));
});

test("保存消息建议使用合法的 Markdown 文件名", () => {
  expect(messageFilename("# 需求/方案: 1?")).toBe("需求_方案_ 1_.md");
  expect(messageFilename("CON")).toBe("_CON.md");
  expect(messageFilename("...")).toBe("对话消息.md");
});

test("拖入项目路径时去重、处理空格并区分同名前缀的其他目录", () => {
  expect(fileReferences("/app/", ["/app/a", "/app/a", "/app/my file.ts", "/app2/b"]))
    .toBe('./a "./my file.ts" /app2/b');
  expect(fileReferences("C:\\work", ["C:\\work\\src\\main.ts", "D:\\docs\\报告.pdf"]))
    .toBe("./src/main.ts D:/docs/报告.pdf");
});

test("日报提示词按当天 Git 提交和业务模块归纳并要求量化依据", () => {
  for (const word of ["今天", "Git", "业务模块", "功能点", "量化", "不要编造"]) {
    expect(DAILY_SUMMARY_PROMPT).toContain(word);
  }
});
