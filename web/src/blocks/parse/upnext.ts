// upnext: what's coming, as a row of cards like Today's Up next (blocks/UpNext.tsx draws them), from hermes-genui
// (blocks/upnext.py and web/src/blocks/upnext/read.ts).
import type { IconName } from "../../components/Icon";
import type { ReadChild } from "./containers";
import { clean, firstList, firstText, firstTextOrNumber, icon, keepFirst, type Trail } from "./fields";
import { capDetails, readItemInfo, type ItemInfo } from "./info";

export type UpNextState = "overdue" | "today" | "soon";
export type UpNextItem = {
  date: string; title: string; kind: string; icon?: IconName; time?: string; amount?: string; ask?: string;
  state?: UpNextState; stateText?: string;
} & ItemInfo;
export type UpNextBlock = { type: "upnext"; title?: string; items: UpNextItem[] };

const STATES: UpNextState[] = ["overdue", "today", "soon"];
const MAX_ITEMS = 12;

// The kinds Today's cards know (components/EventArt.tsx KIND_BG), and the everyday words mapped onto them.
const KINDS = new Set([
  "medical", "meeting", "call", "birthday", "celebration", "travel", "meal", "fitness", "card", "bill", "insurance",
  "delivery", "school", "show", "general",
]);
const ALIASES: Record<string, string> = {
  flight: "travel", trip: "travel", train: "travel", drive: "travel", appointment: "medical", dentist: "medical",
  doctor: "medical", order: "delivery", package: "delivery", parcel: "delivery", shopping: "delivery", payment: "bill",
  invoice: "bill", dinner: "meal", lunch: "meal", brunch: "meal", breakfast: "meal", gym: "fitness", workout: "fitness",
  run: "fitness", hike: "fitness", wedding: "celebration", party: "celebration", concert: "show", event: "show",
  class: "school", sight: "show", sightseeing: "show", tour: "show",
};

/** A card's kind for any word the model wrote: "flight" → "travel"; "bill" → "bill"; "whatever" → "general". */
export function kindOf(v: unknown): string {
  const word = firstText([v], 30)?.toLowerCase() ?? "";
  if (KINDS.has(word)) return word;
  return ALIASES[word] ?? "general";
}

/**
 * upnext: items (also `events`), up to 12, each {date (YYYY-MM-DD), title (also `name`), kind (birthday, bill, travel,
 * meal, show …; everyday words map onto these), icon (one of the app's names; else the kind's), time, amount, ask (a
 * tap fills the composer with it), state (overdue | today | soon) with stateText}; title over the row.
 *   {type: "upnext", events: [{date: "2026-11-24", name: "Flight to Austin", kind: "flight"}, {title: "No date"}]}
 *   → {type: "upnext", items: [{date: "2026-11-24", title: "Flight to Austin", kind: "travel"}]}, noted items.1
 * An item may carry details (info); at most 12 do.
 * Dropped: no item with a date and a title.
 */
export function readUpNext(raw: any, here: Trail, readChild: ReadChild): UpNextBlock | null {
  const items: UpNextItem[] = [];
  const list = firstList([raw.items, raw.events]) ?? [];
  list.forEach((it: any, i: number) => {
    const at = here.at("items").at(i);
    const date = firstText([it?.date], 40)?.slice(0, 10);
    const title = firstText([it?.title, it?.name], 80);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) {
      at.drop("item needs a date (YYYY-MM-DD) and a title");
      return;
    }
    const state = STATES.includes(it?.state) ? (it.state as UpNextState) : undefined;
    let stateText: string | undefined;
    if (state) stateText = firstText([it?.stateText, it?.state_text], 40);
    items.push(clean({
      date, title, kind: kindOf(it?.kind), icon: icon(it?.icon), time: firstText([it?.time], 20),
      amount: firstTextOrNumber([it?.amount], 20), ask: firstText([it?.ask], 160), state, stateText,
      ...readItemInfo(it, at, readChild),
    }));
  });
  if (!items.length) return here.drop("upnext has no item with a date and a title");
  const kept = capDetails(keepFirst(items, MAX_ITEMS, here, "items"), here);
  return clean({ type: "upnext" as const, title: firstText([raw.title], 60), items: kept });
}
