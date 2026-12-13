// How things arrive and change (styles.css, "Motion"). Motion only answers an event: something arrived, he tapped, a
// state changed. These are the few decisions behind it, kept small so they can be tested.
import { createContext, useEffect, useState } from "react";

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

/** Whether the browser already animated this trip back itself (Safari's edge swipe in a browser tab draws the page
 *  sliding away), so the app must not animate the same change again. Read from the popstate event before it.
 *    a back swipe Safari animated (hasUAVisualTransition true)  -> true
 *    the Back button, or a browser without the flag             -> false */
export function browserAnimatedBack(e: { hasUAVisualTransition?: boolean }): boolean {
  return e.hasUAVisualTransition === true;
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

/** Whether what is being drawn arrived while the chat was open (Chat.tsx provides it around a fresh reply's body):
 *  a chart in it draws itself once; one from history is simply there. */
export const Arriving = createContext(false);

/** The class that makes a chart draw itself: its line traced by its stroke, its bars grown from the baseline.
 *    arriving (a reply that streamed in while he watched) -> "chart-arrive";  from history -> "" (drawn at once) */
export function chartArrivalClass(arriving: boolean): string {
  if (arriving) return "chart-arrive";
  return "";
}

/** Which side a tab's content comes in from, as the tabs sit left to right: the next one to the right comes from the
 *  right, an earlier one from the left, the same one not at all.
 *    (0, 2) -> "right";  (2, 1) -> "left";  (1, 1) -> null */
export function tabComesFrom(from: number, to: number): "right" | "left" | null {
  if (to > from) return "right";
  if (to < from) return "left";
  return null;
}

/** Whether he asked for less motion; false where there is no window (tests). */
export function wantsLessMotion(win: MotionWindow | undefined = globalThis.window): boolean {
  return win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** How long something takes to fold shut (styles.css --dur). */
export const FOLD_MS = 300;

export type FoldState = "open" | "closing" | "shut";

/** Whether something just closed should stay drawn while it folds shut: only when it was open, and nothing else took
 *  its place (opening another item's details swaps them at once).
 *    (wasOpen, nothing else opened) -> true;  (wasOpen, another item opened) -> false;  (was shut) -> false */
export function foldsShut(wasOpen: boolean, somethingElseOpened: boolean): boolean {
  return wasOpen && !somethingElseOpened;
}

/** Open, closing (still drawn for FOLD_MS while it folds shut) or shut. `swapped`: another item opened in its place. */
export function useFold(open: boolean, swapped: boolean): FoldState {
  const [before, setBefore] = useState(open);
  const [closing, setClosing] = useState(false);
  // Decided while drawing, so the closing peek is never taken off the page for a frame (React's "state from props").
  if (open !== before) {
    setBefore(open);
    setClosing(!open && foldsShut(before, swapped));
  }
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(false), FOLD_MS);
    return () => clearTimeout(timer);
  }, [closing]);
  if (open) return "open";
  if (closing) return "closing";
  return "shut";
}

/** Where the chat's header and composer draw their hairline: only once content is scrolled under them. 1px of slack,
 *  so a rounding scroll position never flickers a line.
 *    at the very top of a long chat (0 of 2000, 800 shown)   -> header no, composer yes
 *    in the middle (600)                                      -> both
 *    at the bottom (1200, so 1200 + 800 = 2000)               -> header yes, composer no
 *    a short chat that doesn't scroll                         -> neither */
export function edgeLines(scrollTop: number, scrollHeight: number, clientHeight: number): { top: boolean; bottom: boolean } {
  const top = scrollTop > 1;
  const bottom = scrollHeight - scrollTop - clientHeight > 1;
  return { top, bottom };
}

/** A box on screen, as getBoundingClientRect gives it. */
export type Box = { left: number; top: number; width: number; height: number };

/** The move that puts a sent message's bubble back where the composer field was, so it can grow from there into its
 *  place (a FLIP: the bubble is laid out in place, drawn at the field, then let go). The answer is the start
 *  transform, with its origin at the top left. Either box missing or empty -> null (the message just rises).
 *    field at (20, 780) 300x44, bubble at (180, 400) 150x46 -> move (-160, 380), scale (2, 0.957)
 *    a bubble not laid out yet (0x0)                          -> null */
export function flipFrom(from: Box | null, to: Box | null): { x: number; y: number; sx: number; sy: number } | null {
  if (!from || !to) return null;
  if (from.width <= 0 || from.height <= 0 || to.width <= 0 || to.height <= 0) return null;
  return { x: from.left - to.left, y: from.top - to.top, sx: from.width / to.width, sy: from.height / to.height };
}
