// Where a tooltip sits and when it shows (components/Tooltip.tsx draws it). Kept apart from the component so the
// decisions can be tested without a browser.

/** A pointer resting on a control this long shows its tooltip: long enough that sweeping across the screen shows none. */
export const HOVER_MS = 450;
/** A finger held this long on a control shows its tooltip; a shorter touch is an ordinary tap. */
export const LONG_PRESS_MS = 500;
/** After a long-press, the tooltip stays this long once the finger lifts, so there is time to read it. */
export const PRESS_LINGER_MS = 1500;
/** The gap between the control and its tooltip, and the least room kept from the window's edges, in px. */
export const GAP = 6;
export const EDGE = 8;

export type Box = { top: number; left: number; width: number; height: number };
export type Placement = { top: number; left: number; side: "above" | "below" };

/** Whether the tooltip goes above the control or below it. Above is the default, so a finger on a phone doesn't
 *  cover it; below only when there isn't room above (with the gap and the edge margin) and there is more room below.
 *  Worked examples, with a 30 px tall tooltip in an 800 px tall window:
 *    a button at the top of the window (top 10)      -> below (only 10 px above it)
 *    a button in the middle (top 400)                -> above
 *    a 20 px window (no room either way, top 0)      -> above (below is no better, so the default stands) */
export function sideFor(anchor: Box, tipHeight: number, windowHeight: number): "above" | "below" {
  const roomAbove = anchor.top - GAP - EDGE;
  const roomBelow = windowHeight - (anchor.top + anchor.height) - GAP - EDGE;
  const fitsAbove = roomAbove >= tipHeight;
  if (fitsAbove) return "above";
  if (roomBelow > roomAbove) return "below";
  return "above";
}

/** Where the tooltip's top-left corner goes, in window px: centred on the control, on the side sideFor picks, and
 *  moved sideways so it never leaves the window.
 *  Worked examples, a 100 px wide tooltip in a 390 px wide window:
 *    a button centred at x 200                 -> left 150 (centred)
 *    a button at the left edge (centre x 18)   -> left 8 (pushed right to the edge margin)
 *    a button at the right edge (centre x 380) -> left 282 (pushed left so its right side stays 8 px in) */
export function placeTip(anchor: Box, tip: { width: number; height: number }, win: { width: number; height: number }): Placement {
  const side = sideFor(anchor, tip.height, win.height);
  const top = side === "above" ? anchor.top - GAP - tip.height : anchor.top + anchor.height + GAP;
  const centred = anchor.left + anchor.width / 2 - tip.width / 2;
  const rightmost = win.width - EDGE - tip.width;
  const left = Math.max(EDGE, Math.min(centred, rightmost));
  return { top, left, side };
}
