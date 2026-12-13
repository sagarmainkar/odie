// Swiping a Pulse "Needs you" card with a finger (components/SwipeCard.tsx): left puts it off (its Later button),
// right marks it handled (its Done button). The buttons stay; a swipe is only a quicker way to press one of them.

/** How far a finger moves before the gesture is read as a swipe or a scroll. */
export const DECIDE_PX = 10;
/** How far across the card a slow drag must go for its release to act: 35% of its width. */
export const FAR_SHARE = 0.35;
/** A flick: a release this fast (px per ms) acts however short the drag, once it is past FLICK_MIN_PX. */
export const FLICK_SPEED = 0.5;
export const FLICK_MIN_PX = 24;

export type SwipeIntent = "wait" | "swipe" | "scroll";
export type SwipeAction = "none" | "later" | "done";

/** What a finger's first move means, decided once within its first 10px: sideways more than up or down is a swipe,
 *  anything else is the page scrolling (never taken over).
 *    moved 4px right, 2px down   -> wait (not decided yet)
 *    moved 12px right, 3px down  -> swipe
 *    moved 3px right, 14px down  -> scroll
 *    moved 10px right, 10px down -> scroll (a diagonal is a scroll: the page keeps it) */
export function swipeIntent(dx: number, dy: number): SwipeIntent {
  const across = Math.abs(dx);
  const down = Math.abs(dy);
  if (across < DECIDE_PX && down < DECIDE_PX) return "wait";
  if (across > down) return "swipe";
  return "scroll";
}

/** What letting go does: past 35% of the card's width, or a fast flick the same way, carries the card out; short of
 *  that it springs back. Left is Later, right is Done. Velocity is px per ms along x, at the release.
 *    dx -150 on a 340px card, slow           -> later (44% across)
 *    dx  80 on a 340px card, slow            -> none (24%: springs back)
 *    dx  40, velocity 0.9 (a flick right)    -> done
 *    dx  40, velocity -0.9 (flicked back)    -> none (the flick undoes the drag)
 *    dx  10, velocity 2 (a tap that slid)    -> none (under 24px)
 *    dx  120, dy 200 (mostly down)           -> none */
export function swipeAction({ dx, dy, velocity, width }: { dx: number; dy: number; velocity: number; width: number }): SwipeAction {
  if (Math.abs(dy) > Math.abs(dx)) return "none";
  const fast = Math.abs(velocity) >= FLICK_SPEED;
  const sameWay = Math.sign(velocity) === Math.sign(dx);
  if (fast && !sameWay) return "none";  // flicked back the other way: he changed his mind
  const far = width > 0 && Math.abs(dx) >= width * FAR_SHARE;
  const flick = fast && Math.abs(dx) >= FLICK_MIN_PX;
  if (!far && !flick) return "none";
  if (dx < 0) return "later";
  return "done";
}
