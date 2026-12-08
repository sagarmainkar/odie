// A button that is only an icon: the icon, its words for screen readers (aria-label), and the same words as a
// tooltip for everyone else. At least 36 px each way, so a thumb finds it (web/scripts/screens.mjs checks this).
// For an action that sends, deletes or pays, put a word beside the icon instead (a plain button with <Icon>):
// icon-only is for minor actions.
//
//   <IconButton icon="refresh" label="Refresh" onClick={refreshApp} className="pill w-11 px-0" />
import type { ButtonHTMLAttributes, Ref } from "react";
import { Icon, type IconName, type IconSize } from "./Icon";
import { Tooltip } from "./Tooltip";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label" | "title"> & {
  icon: IconName;
  /** What the button does, in a few words: read by screen readers and shown as the tooltip. */
  label: string;
  /** Different tooltip words, when the label alone would not explain (e.g. "Couldn't copy: select the text instead"). */
  tip?: string;
  size?: IconSize;
  filled?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

/** The look when the caller gives none: a quiet round 36 px button. */
const PLAIN = "w-9 h-9 rounded-full flex items-center justify-center text-muted active:text-ink disabled:opacity-50";

export function IconButton({ icon, label, tip, size = 20, filled, className = PLAIN, type = "button", ref, ...rest }: Props) {
  return (
    <Tooltip label={tip ?? label}>
      <button ref={ref} type={type} aria-label={label} className={`min-w-9 min-h-9 ${className}`} {...rest}>
        <Icon name={icon} size={size} filled={filled} />
      </button>
    </Tooltip>
  );
}
