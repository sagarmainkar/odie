// How things arrive and change (styles.css, "Motion"). Motion only answers an event: something arrived, he tapped, a
// state changed. These are the few decisions behind it, kept small so they can be tested.

// How far apart the pieces of an arriving board start (a timeline's stops, a grid's tiles, a list's rows).
export const STAGGER_MS = 40;
// Pieces after this many start together with the last one, so a long board is never held back.
export const STAGGER_MAX = 6;

/** Whether a message rises in: only one that arrived while the chat was open (he sent it, a reply streamed in, a live
 *  card came). Anything loaded from history is simply there.
 *    {fresh: true} (just sent, or a live reply)   -> true
 *    {} (loaded from history, or reloaded after)  -> false */
export function risesIn(m: { fresh?: boolean }): boolean {
  return m.fresh === true;
}

/** When the nth piece of an arriving board starts (0 is the first), in ms: 40 ms apart after the board itself, the
 *  sixth and every later piece together, so the last one never waits more than 240 ms.
 *    0 -> 40;  1 -> 80;  5 -> 240;  9 -> 240 */
export function staggerDelay(n: number): number {
  const place = Math.min(Math.max(n, 0), STAGGER_MAX - 1);
  return STAGGER_MS * (place + 1);
}

type TransitionDoc = { startViewTransition?: unknown };
type MotionWindow = { matchMedia?: (query: string) => { matches: boolean } };

/** Whether moving between Today, a chat and Settings slides across with the View Transitions API: only where the
 *  browser has it and he hasn't asked for less motion. Otherwise the screen changes at once.
 *    a browser with document.startViewTransition, no reduced motion -> true
 *    the same browser with prefers-reduced-motion: reduce           -> false
 *    a browser without startViewTransition (or no page at all)     -> false */
export function canSlideScreens(doc: TransitionDoc | undefined, win: MotionWindow | undefined): boolean {
  if (!doc || typeof doc.startViewTransition !== "function") return false;
  const reduced = win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  return !reduced;
}

// The order of the screens, left to right, for the direction a change slides in.
const SCREEN_ORDER = ["today", "chat", "settings"];

/** Which way a change of screen slides: "forward" (the new screen comes from the right) when it sits further right in
 *  Today, Chat, Settings; "back" otherwise.
 *    ("today", "chat") -> "forward";  ("settings", "today") -> "back";  ("chat", "brain") -> "forward" (unknown: right) */
export function slideDirection(from: string, to: string): "forward" | "back" {
  const a = SCREEN_ORDER.indexOf(from);
  let b = SCREEN_ORDER.indexOf(to);
  if (b < 0) b = SCREEN_ORDER.length;
  return b >= a ? "forward" : "back";
}

/** A 10 ms tap on the phone for a decision he made (Allow on a card), where the browser can; nothing elsewhere. */
export function tapFeel(): void {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & { vibrate?: (ms: number) => boolean };
  if (typeof nav.vibrate !== "function") return;
  try { nav.vibrate(10); } catch { /* not allowed here */ }
}
