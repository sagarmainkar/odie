// Where an item's details (the panel its ⓘ opens, Details.tsx) go and how their blocks are laid out. Pure sums, so
// they stay testable: the sheet or the popover, the popover's place beside its ⓘ and its width, and the details'
// blocks split into the body, a facts list and an action row.
import type { Block } from "./parse";

/** A box on the page, in the window's own coordinates (getBoundingClientRect). */
export type Box = { left: number; top: number; width: number; height: number };
export type Side = "right" | "left" | "below" | "above";
export type Spot = { left: number; top: number; side: Side };

/** From this window width up, details open as a popover beside the ⓘ; below it, as a sheet from the bottom. */
export const POPOVER_FROM = 640;

/** How details open in a window this wide: a bottom sheet on a phone, a popover beside the item on anything wider.
 *  390 (a phone) -> "sheet";  639 -> "sheet";  640 (a small tablet) -> "popover";  1280 -> "popover" */
export function detailsLook(windowWidth: number): "sheet" | "popover" {
  if (windowWidth >= POPOVER_FROM) return "popover";
  return "sheet";
}

/** How far the popover keeps from the window's edges, and from its ⓘ. */
export const INSET = 8;
const GAP = 8;
/** The popover's top sits this far above the middle of its ⓘ when it opens to a side, so its title lines up with it. */
const TITLE_Y = 24;

/** v held between lo and hi (lo wins when they cross). */
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The popover's place beside `anchor` (the ⓘ) in the window `view`: right of it, else left, else below, else above,
 * wholly inside the window, 8px clear of its edges; along the side it slides to stay inside. null when no side has
 * room (Details.tsx then opens a sheet instead).
 *   window 1280×800, ⓘ at x 300 y 200, popover 340×300 → {side: "right", left: 324, top: 186}
 *   the same ⓘ at x 1200 → {side: "left", left: 852, top: 186}
 *   a popover 900px tall in an 800px window → null
 */
export function placePopover(anchor: Box, size: { width: number; height: number }, view: Box): Spot | null {
  const x0 = view.left + INSET;
  const y0 = view.top + INSET;
  const x1 = view.left + view.width - INSET;
  const y1 = view.top + view.height - INSET;
  const { width: w, height: h } = size;
  const middleX = anchor.left + anchor.width / 2;
  const middleY = anchor.top + anchor.height / 2;
  const fits = (left: number, top: number) => left >= x0 && top >= y0 && left + w <= x1 && top + h <= y1;
  const tryAt = (side: Side, left: number, top: number): Spot | null => (fits(left, top) ? { side, left, top } : null);

  const sideTop = clamp(middleY - TITLE_Y, y0, y1 - h);
  const acrossLeft = clamp(middleX - w / 2, x0, x1 - w);
  return tryAt("right", anchor.left + anchor.width + GAP, sideTop)
    ?? tryAt("left", anchor.left - GAP - w, sideTop)
    ?? tryAt("below", acrossLeft, anchor.top + anchor.height + GAP)
    ?? tryAt("above", acrossLeft, anchor.top - GAP - h);
}

const MAX_FACTS = 8;

/**
 * Whether a block in details reads as facts, a label and its value per line: a table of exactly 2 columns with blank
 * headers, at most 8 rows, no caption and no highlight. The block guide writes such a table as columns ["", ""].
 *   columns ["", ""], rows [["Entry", "Free"], ["Hours", "8-5"]] → true;  columns ["Before", "After"] → false (its
 *   headers would be lost);  columns ["", "", ""] → false
 */
export function isFacts(block: Block): boolean {
  if (block.type !== "table") return false;
  const blankHeaders = block.columns.length === 2 && block.columns.every((name) => !name.trim());
  return blankHeaders && block.rows.length <= MAX_FACTS && !block.caption && !block.highlight;
}

/** Wide enough for what the details hold: 480px when a chart or a table that isn't facts is among them (also inside a
 *  row or a section), else 340px.  [text, images] → 340;  [section [chart]] → 480;  [facts table, link] → 340 */
export function popoverWidth(info: Block[]): 340 | 480 {
  const wide = (b: Block): boolean => {
    if (b.type === "chart") return true;
    if (b.type === "table") return !isFacts(b);
    if (b.type === "row" || b.type === "section") return b.children.some(wide);
    return false;
  };
  if (info.some(wide)) return 480;
  return 340;
}

const ACTION_KINDS: ReadonlySet<string> = new Set(["link", "button"]);

/**
 * How details are laid out, so every panel looks finished without the model saying how: the first facts table (see
 * isFacts) becomes a label-and-value list where it stood, and the links and buttons the details end with become one
 * row of actions. Everything else stays in the model's order.
 *   [images, text, facts table, link, button] → body [images, text], facts (the table's rows) at 2, actions [link, button]
 *   [text, link, text] → body [text, link, text] (the link isn't at the end), no actions
 */
export function arrangeDetails(info: Block[]): { body: Block[]; facts?: [string, string][]; factsAt?: number; actions: Block[] } {
  let start = info.length;
  while (start > 0 && ACTION_KINDS.has(info[start - 1].type)) start -= 1;
  const body = info.slice(0, start);
  const actions = info.slice(start);
  const at = body.findIndex(isFacts);
  if (at < 0) return { body, actions };
  const [table] = body.splice(at, 1);
  const rows = table.type === "table" ? table.rows : [];
  const facts = rows.map(([label, value]) => [label ?? "", value ?? ""] as [string, string]);
  return { body, facts, factsAt: at, actions };
}

/** What a screen reader hears for an ⓘ: "Details: Kempty Falls". */
export function detailsLabel(title: string): string {
  return `Details: ${title}`;
}
