import { clean, firstList, firstText, firstTextOrNumber, https, icon, keepFirst, type Trail } from "./fields";
import type { IconName } from "../../components/Icon";
import type { ReadChild } from "./containers";
import { capDetails, readItemInfo, type ItemInfo } from "./info";

export type ListItem = {
  title: string; subtitle?: string; value?: string; bar?: number; icon?: IconName; image?: string; run?: string; url?: string;
} & ItemInfo;
export type ListBlock = { type: "list"; title?: string; ranked: boolean; max?: number; items: ListItem[] };

const MAX_ITEMS = 12;

/**
 * list: rich rows for rankings, search results, places or a short set of picks.
 * - items (also `rows`), up to 12: {title (also `name`/`label`, else `text`), subtitle (also `description`/`detail`/
 *   `note`/`text`), value: the right-hand text (also `price`/`rating`/`score`/`meta`/`badge`; numbers become text),
 *   icon or image (https), run (tap sends a message, also `ask`) or url (https, opens)}. A plain string is a title-only
 *   row.
 * - ranked: true numbers the rows (also `numbered`). title: optional heading over the list.
 * - bar: a number on a row draws a small track against `max` (a number above 0; else the largest bar), as hermes-genui's
 *   list does; a row with no value shows the bar number. A value written as null reads "–" (unknown, not blank).
 *   {type: "list", numbered: true, items: ["Third Wave", {name: "Dyu Art Café", description: "Garden seats", rating: 4.6}]}
 *   → {type: "list", ranked: true, items: [{title: "Third Wave"}, {title: "Dyu Art Café", subtitle: "Garden seats", value: "4.6"}]}
 * A row may carry details (info: up to 6 small blocks shown on tap, parse/info.ts); at most 12 rows keep theirs.
 * Dropped: no item with a title.
 */
export function readList(raw: any, here: Trail, readChild: ReadChild): ListBlock | null {
  const list = firstList([raw.items, raw.rows]);
  if (!list) return here.drop("list needs items");
  const items: ListItem[] = [];
  list.forEach((item, i) => {
    const rowAt = here.at("items").at(i);
    const row = readListItem(item);
    if (!row) {
      rowAt.drop("row has no title");
      return;
    }
    items.push({ ...row, ...readItemInfo(item, rowAt, readChild) });
  });
  if (!items.length) return here.drop("list has no row with a title");
  const ranked = raw.ranked === true || raw.numbered === true;
  const title = firstText([raw.title], 60);
  const kept = capDetails(keepFirst(items, MAX_ITEMS, here, "rows"), here);
  const max = positiveNumber(raw.max);
  return clean({ type: "list" as const, title, ranked, max, items: kept });
}

/** A number above 0, or undefined: 100 → 100;  0 → undefined;  "100" → undefined */
function positiveNumber(v: unknown): number | undefined {
  if (typeof v === "number" && isFinite(v) && v > 0) return v;
  return undefined;
}

/** A bar's length: a finite number of 0 or more, or undefined (no bar).  62 → 62;  -3 → undefined;  "62" → undefined */
function barOf(v: unknown): number | undefined {
  if (typeof v === "number" && isFinite(v) && v >= 0) return v;
  return undefined;
}

/**
 * The value slot's text: the first of `value`, `price`, `rating`, `score`, `meta`, `badge` the row carries. A null in
 * that field is a value written down as unknown, so the slot reads "–"; a row with none falls back to its bar number.
 *   {price: null} → "–";  {rating: 4.6} → "4.6";  {value: "", badge: "Iconic"} → "Iconic";  {bar: 62} → "62";  {} → undefined
 */
function valueOf(item: any, bar: number | undefined): string | undefined {
  for (const field of ["value", "price", "rating", "score", "meta", "badge"]) {
    if (!(field in item)) continue;
    if (item[field] === null) return "–";
    const text = firstTextOrNumber([item[field]], 30);
    if (text !== undefined) return text;
  }
  if (bar === undefined) return undefined;
  return String(bar);
}

/**
 * A ranked list under a name models guess when they draw from memory ("ranked", "ranked list", "ranking"): read as a
 * list with numbered rows. A row's `rank` is ignored, since the order is the rank.
 *   {type: "ranked", items: [{rank: 1, name: "Vidyarthi Bhavan", detail: "MG Road"}]}
 *   → {type: "list", ranked: true, items: [{title: "Vidyarthi Bhavan", subtitle: "MG Road"}]}
 */
export function readRankedList(raw: any, here: Trail, readChild: ReadChild): ListBlock | null {
  return readList({ ...raw, ranked: true }, here, readChild);
}

/**
 * One row, or null when it has no title. With no title, name or label, the row's `text` is its title (up to 160
 * characters: it is all the row says); otherwise `text` is the line under it. The value may come as `score` or `badge`.
 *   {text: "**MTR**, the gold standard", score: 5}  → {title: "**MTR**, the gold standard", value: "5"}
 *   {name: "CTR", text: "Benne dosa", badge: "Iconic"} → {title: "CTR", subtitle: "Benne dosa", value: "Iconic"}
 */
function readListItem(item: any): ListItem | null {
  if (typeof item === "string") {
    const title = firstText([item], 80);
    return title ? { title } : null;
  }
  if (!item || typeof item !== "object") return null;
  const named = firstText([item.title, item.name, item.label], 80);
  const title = named ?? firstText([item.text], 160);
  if (!title) return null;
  const textUnder = named ? item.text : undefined;  // a text already used as the title isn't repeated under it
  const bar = barOf(item.bar);
  return clean({
    title,
    subtitle: firstText([item.subtitle, item.description, item.detail, item.note, textUnder], 160),
    value: valueOf(item, bar),
    bar,
    icon: icon(item.icon),
    image: https(item.image),
    run: firstText([item.run, item.ask], 300),
    url: https(item.url),
  });
}
