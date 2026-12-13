// Things open, they don't just appear (open.css draws it). A Pulse card grows into its chat and a drawn block lifts to
// full screen; going back shrinks each into the place it came from. One View Transitions name, "morph", is given to
// the thing tapped and then to the surface it becomes, so the browser draws one box growing between the two. Where the
// browser has no view transitions, or he asked for less motion, nothing here runs and things change at once as before.
import { flushSync } from "react-dom";
import { canSlideScreens } from "./motion";

export type MorphWay = "open" | "back";

const NAME = "morph";
// How long Back waits for Pulse's cards to load again before it gives up and slides as before. The old screen stays
// still meanwhile, so this is kept short.
const CARD_WAIT_MS = 400;
// A card tap reaches the screen change through the address (#chat?q=…), a moment later; a tap older than this
// belongs to something else (a link it opened in a new window), never to a later trip to the chat.
const TAP_FRESH_MS = 1000;

type StartTransition = (update: () => Promise<void>) => { finished: Promise<void> };
let runs = 0;  // counts morphs, so one that was cut short by the next doesn't tidy away the next one's marks

/** Grows `from` into the element `to` finds once `change` has run ("open"), or shrinks `from` into it ("back").
 *  `change` is the React change; it runs inside flushSync so the new screen is drawn before the browser looks.
 *  `to` may wait (Pulse loads its cards again); when it finds nothing, the change slides back like any other screen
 *  change. Returns false where the browser can't (the caller then changes at once, as before). */
export function morph(way: MorphWay, from: HTMLElement, change: () => void,
  to: () => HTMLElement | null | Promise<HTMLElement | null>): boolean {
  if (!canSlideScreens(document, window)) return false;
  const run = ++runs;
  const root = document.documentElement;
  root.dataset.morph = way;
  if (way === "open") root.style.setProperty("--morph-radius", radiusOf(from));
  from.style.viewTransitionName = NAME;
  from.getBoundingClientRect();  // laid out before the old picture is taken (Safari can miss a name set this tick)
  let target: HTMLElement | null = null;
  const start = (document as Document & { startViewTransition: StartTransition }).startViewTransition.bind(document);
  const transition = start(async () => {
    from.style.viewTransitionName = "";
    flushSync(change);
    target = await to();
    if (!target) {  // nothing to shrink into: the old surface slides away instead
      root.dataset.morph = "gone";
      root.dataset.slide = "back";
      return;
    }
    if (way === "back") root.style.setProperty("--morph-radius", radiusOf(target));
    target.style.viewTransitionName = NAME;
  });
  transition.finished.catch(() => {}).finally(() => {
    if (target) target.style.viewTransitionName = "";
    if (run === runs) delete root.dataset.morph;
  });
  return true;
}

/** The corner radius the growing box starts from (or shrinks to): the small thing's own, or, for a wrapper with square
 *  corners, its first child's (a chart's card inside Enlarge's wrapper).
 *    a Pulse card with border-radius 18px           -> "18px"
 *    a wrapper at 0px whose chart card has 18px     -> "18px"
 *    nothing rounded                                -> "0px" */
export function radiusOf(el: Element): string {
  const own = getComputedStyle(el).borderTopLeftRadius;
  if (parseFloat(own) > 0) return own;
  const child = el.firstElementChild;
  if (!child) return "0px";
  const childs = getComputedStyle(child).borderTopLeftRadius;
  if (parseFloat(childs) > 0) return childs;
  return "0px";
}

// ---- Pulse card <-> its chat ----

type CardPlace = { key: string; scrollTop: number };  // the card's ref, and how far Pulse was scrolled
let tapped: (CardPlace & { card: HTMLElement; at: number }) | null = null;  // the card just tapped, on its way to chat
let openedFrom: CardPlace | null = null;  // the card the open chat grew from, for Back

/** A Pulse card was tapped to open its chat: remembered with how far Pulse was scrolled, for the screen change that
 *  follows. `card` carries data-card (its ref). */
export function cardTapped(card: Element | null): void {
  if (!(card instanceof HTMLElement) || !card.dataset.card) return;
  const scrollTop = card.closest("[data-pulse-scroll]")?.scrollTop ?? 0;
  tapped = { card, key: card.dataset.card, scrollTop, at: Date.now() };
}

/** Which morph a change of screen gets: "open" when a Pulse card was just tapped on the way from Pulse to the chat,
 *  "back" when he goes from that chat straight back to Pulse, otherwise none (the usual slide).
 *    ("today", "chat", card just tapped, -)        -> "open"
 *    ("today", "chat", no card tapped (Ask bar), -) -> null
 *    ("chat", "today", -, it grew from a card)      -> "back"
 *    ("chat", "settings", -, it grew from a card)   -> null (and the card is forgotten) */
export function screenMorph(from: string, to: string, cardJustTapped: boolean, grewFromCard: boolean): MorphWay | null {
  if (from === "today" && to === "chat" && cardJustTapped) return "open";
  if (from === "chat" && to === "today" && grewFromCard) return "back";
  return null;
}

/** For App's change of screen: runs it as a card growing into its chat or shrinking back, when that is what this change
 *  is. Returns false when it is not (or the browser can't), and the caller slides as before. */
export function morphScreens(from: string, to: string, change: () => void): boolean {
  const tap = tapped;
  const back = openedFrom;
  tapped = null;
  openedFrom = null;
  const tapCounts = tap !== null && tapStillCounts(tap.at, Date.now(), tap.card.isConnected);
  const way = screenMorph(from, to, tapCounts, back !== null);
  const chat = document.querySelector<HTMLElement>('[data-screen="chat"]');
  if (!way || !chat) return false;
  if (way === "open" && tap) {
    const opened = morph("open", tap.card, change, () => chat);
    if (opened) openedFrom = { key: tap.key, scrollTop: tap.scrollTop };
    return opened;
  }
  if (way === "back" && back) return morph("back", chat, change, () => cardBackInPlace(back));
  return false;
}

/** Whether a remembered card tap still belongs to this change of screen: tapped under a second ago and still on Pulse.
 *    tapped 30 ms ago, card still drawn  -> true
 *    tapped 5 s ago (it opened a link)   -> false
 *    the card has gone from the page     -> false */
export function tapStillCounts(tappedAt: number, now: number, cardOnPage: boolean): boolean {
  return cardOnPage && now - tappedAt < TAP_FRESH_MS;
}

/** Waits for Pulse to draw the card again (it loads its cards anew), then scrolls Pulse back to where it was left. Null when the card doesn't come within CARD_WAIT_MS (handled or dismissed meanwhile, or slow to load). */
async function cardBackInPlace(place: CardPlace): Promise<HTMLElement | null> {
  const until = Date.now() + CARD_WAIT_MS;
  let card = findCard(place.key);
  while (!card && Date.now() < until) {
    await new Promise((done) => setTimeout(done, 16));
    card = findCard(place.key);
  }
  if (!card) return null;
  const pulse = card.closest("[data-pulse-scroll]");
  if (pulse) pulse.scrollTop = place.scrollTop;
  return card;
}

function findCard(key: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("[data-card]")) {
    if (el.dataset.card === key) return el;
  }
  return null;
}
