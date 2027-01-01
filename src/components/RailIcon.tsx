import todos from "../assets/rail/todos.png";
import canvas from "../assets/rail/canvas.png";
import plus from "../assets/rail/plus.png";
import quota from "../assets/rail/quota.png";
import settings from "../assets/rail/settings.png";
import git from "../assets/rail/git.png";
import prompts from "../assets/rail/prompts.png";
import markdown from "../assets/rail/markdown.png";
const ICONS = {
  todos,
  canvas,
  plus,
  quota,
  settings,
  git,
  prompts,
  markdown,
} as const;

export type RailIconName = keyof typeof ICONS;

export function RailIcon({ name }: { name: RailIconName }) {
  return <img className="rail-icon" src={ICONS[name]} alt="" draggable={false} />;
}
