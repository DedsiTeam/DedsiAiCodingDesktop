import plus from "../assets/rail/plus.png";
import layoutOne from "../assets/rail/layout-one.png";
import layoutTwo from "../assets/rail/layout-two.png";
import layoutThree from "../assets/rail/layout-three.png";
import layoutFour from "../assets/rail/layout-four.png";
import layoutGrid from "../assets/rail/layout-grid.png";
import quota from "../assets/rail/quota.png";
import settings from "../assets/rail/settings.png";
import git from "../assets/rail/git.png";
const ICONS = {
  plus,
  one: layoutOne,
  two: layoutTwo,
  three: layoutThree,
  four: layoutFour,
  grid: layoutGrid,
  quota,
  settings,
  git,
} as const;

export type RailIconName = keyof typeof ICONS;

export function RailIcon({ name }: { name: RailIconName }) {
  return <img className="rail-icon" src={ICONS[name]} alt="" draggable={false} />;
}
