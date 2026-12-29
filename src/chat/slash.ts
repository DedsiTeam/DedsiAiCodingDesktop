import type { Choice, Session, SlashCommand } from "../types";

export interface SlashEntry {
  name: string;
  description: string;
  hint?: string;
  source: "app" | "agent";
}

export interface SlashQuery {
  name: string;
  argument: string;
  choosing: boolean;
}

const CHOICE_COMMANDS = new Set(["model", "effort", "mode", "permission"]);

export function parseSlash(text: string): SlashQuery | null {
  if (!/^\s*\/[^\n]*$/.test(text)) return null;
  const body = text.trim().slice(1);
  const space = body.search(/\s/);
  if (space < 0) return { name: body.toLowerCase(), argument: "", choosing: false };
  return { name: body.slice(0, space).toLowerCase(), argument: body.slice(space).trim(), choosing: true };
}

export function localCommands(session: Session): SlashEntry[] {
  const list: SlashEntry[] = [
    { name: "help", description: "查看可用命令", source: "app" },
    { name: "new", description: "新建会话", source: "app" },
    { name: "stop", description: "停止当前回复", source: "app" },
    { name: "copy", description: "复制上一条回复", source: "app" },
    { name: "rename", description: "重命名当前会话", hint: "新名称", source: "app" },
    { name: "status", description: "查看当前模型、模式和权限", source: "app" },
  ];
  if (session.config.models.length) list.push({ name: "model", description: "切换模型", hint: "模型名", source: "app" });
  if (session.config.efforts.length > 1) list.push({ name: "effort", description: "设置思考强度", hint: "强度", source: "app" });
  if (session.config.modes.length) list.push({ name: "mode", description: "切换模式", hint: "模式名", source: "app" });
  if (session.config.permissions.length) {
    list.push({ name: "permission", description: "设置权限", hint: "权限名", source: "app" });
  }
  if (session.config.modes.some((mode) => mode.id === "plan")) {
    list.push({ name: "plan", description: "切换到计划模式", hint: "可选说明", source: "app" });
  }
  if (session.config.modes.some((mode) => mode.id === "ask")) {
    list.push({ name: "ask", description: "切换到提问模式", source: "app" });
  }
  return list;
}

export function commandList(session: Session): SlashEntry[] {
  const local = localCommands(session);
  const seen = new Set(local.map((item) => item.name));
  const agent = (session.commands ?? [])
    .filter((item) => !seen.has(item.name))
    .map((item) => ({ ...item, source: "agent" as const }));
  return [...local, ...agent];
}

export function filterCommands(commands: SlashEntry[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return commands;
  return commands.filter(
    (item) => item.name.includes(needle) || item.description.toLowerCase().includes(needle),
  );
}

export function choicesFor(session: Session, name: string): Choice[] {
  if (name === "model") return session.config.models;
  if (name === "effort") return session.config.efforts;
  if (name === "mode") return session.config.modes;
  if (name === "permission") return session.config.permissions;
  return [];
}

export function filterChoices(choices: Choice[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return choices;
  return choices.filter(
    (item) => item.id.toLowerCase().includes(needle) || item.name.toLowerCase().includes(needle),
  );
}

export function matchChoice(choices: Choice[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  return (
    choices.find((item) => item.id.toLowerCase() === needle || item.name.toLowerCase() === needle) ??
    choices.find((item) => item.id.toLowerCase().startsWith(needle) || item.name.toLowerCase().startsWith(needle))
  );
}

export function needsChoice(name: string) {
  return CHOICE_COMMANDS.has(name);
}

export function statusText(session: Session) {
  const label = (choices: Choice[], id: string | null) => choices.find((item) => item.id === id)?.name ?? id ?? "未设置";
  const lines = [`模型：${label(session.config.models, session.config.model)}`];
  if (session.config.efforts.length) lines.push(`思考：${label(session.config.efforts, session.config.effort)}`);
  if (session.config.modes.length) lines.push(`模式：${label(session.config.modes, session.config.mode)}`);
  if (session.config.permissions.length) lines.push(`权限：${label(session.config.permissions, session.config.permission)}`);
  return lines.join("\n");
}

export function helpText(commands: SlashEntry[]) {
  return commands.map((item) => `/${item.name}  ${item.description}`).join("\n");
}

export function agentCommand(session: Session, name: string): SlashCommand | undefined {
  return (session.commands ?? []).find((item) => item.name === name);
}
