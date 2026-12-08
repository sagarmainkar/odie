// Draws one of the app's line icons by name (icons.ts lists them and sets the look: sizes, a 1.5 px line).
//   <Icon name="mail" size={16} />   <Icon name="play" filled />   <Icon name="alert" label="Warning" />
import { DRAWN, strokeFor, type IconName, type IconSize } from "../icons";

export type { IconName, IconSize } from "../icons";

type IconProps = {
  name: IconName;
  size?: IconSize;
  /** Fill the shape too: a solid play or stop button, a starred thread. */
  filled?: boolean;
  /** Words for a screen reader when the icon stands alone and means something; without one it is hidden. */
  label?: string;
  className?: string;
};

export function Icon({ name, size = 20, filled = false, label, className }: IconProps) {
  const Drawn = DRAWN[name];
  const fill = filled ? "currentColor" : "none";
  if (label) {
    return <Drawn size={size} strokeWidth={strokeFor(size)} fill={fill} className={className} role="img" aria-label={label} />;
  }
  return <Drawn size={size} strokeWidth={strokeFor(size)} fill={fill} className={className} aria-hidden="true" />;
}
