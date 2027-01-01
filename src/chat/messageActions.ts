export const DAILY_SUMMARY_PROMPT = `请查看当前项目按本地时间今天的 Git 提交记录及相关变更，站在业务角度写一份简洁的每日工作总结。
按业务模块分组，每个模块按功能点列出解决了什么问题、用户现在能做什么。合并重复提交，避免逐条复述提交日志。
尽量用可核实的数字量化成果，例如新增的功能点数、覆盖的业务场景数、修复的问题数。没有实测数据时，不要编造效率提升、节省时间或业务收益。若今天没有提交，请直接说明。`;

export function messageTitle(text: string) {
  const line = text.split(/\r?\n/).map(s => s.trim()).find(s => s && !s.startsWith("```"));
  const title = line?.replace(/^(?:#{1,6}|[-*+>]|\d+[.)])\s+/, "").replace(/\*\*|`/g, "").trim();
  return Array.from(title || "对话消息").slice(0, 50).join("");
}

export function messageFilename(text: string) {
  const name = messageTitle(text).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[ .]+$/, "");
  return `${/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name) ? "_" : ""}${name || "对话消息"}.md`;
}

export function fileReferences(cwd: string, paths: string[]) {
  const normalize = (s: string) => s.replace(/\\/g, "/");
  const root = normalize(cwd).replace(/\/$/, "") + "/";
  return [...new Set(paths.map(normalize))].map(path => {
    const ref = path.startsWith(root) && path.length > root.length ? "./" + path.slice(root.length) : path;
    return /[\s"]/.test(ref) ? JSON.stringify(ref) : ref;
  }).join(" ");
}
