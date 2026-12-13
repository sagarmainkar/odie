// Where an item's details (what its ⓘ opens, Details.tsx) go and how their blocks are laid out, after hermes-genui
// (core/info/place.ts and arrange.ts). Pure sums, so they stay testable: the panel's place beside its ⓘ on a wide board
// and its width, and the details' blocks split into a collage, the body, a facts list and an action row.
import type { Block } from "./parse";
import type { Photo } from "./parse/info";

/** A box on the page, in the window's own coordinates (getBoundingClientRect). */
export type Box = { left: number; top: number; width: number; height: number };
export type Side = "right" | "left" | "below" | "above";
export type Spot = { left: number; top: number; side: Side };

/** From this board width up, details open as a panel beside the ⓘ; below it, inline under the item (the peek). */
export const DETAILS_WIDE_MIN = 560;

/** How details open on a board this wide (0: not measured yet, which counts as narrow).
 *  390 (a phone) → "peek";  559 → "peek";  560 → "panel";  1100 → "panel" */
export function detailsMode(boardWidth: number): "panel" | "peek" {
  if (boardWidth >= DETAILS_WIDE_MIN) return "panel";
  return "peek";
}

/** How far the panel keeps from the edges of the board and the window. */
export const INSET = 8;
// The gap between the ⓘ and the panel: room for the notch (it reaches 9.5px out) to point at the ⓘ without covering it.
const GAP = 14;
/** The panel's top sits this far above the middle of its ⓘ when it opens to a side, so its title lines up with it. */
const TITLE_Y = 24;

/** v held between lo and hi (lo wins when they cross). */
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The panel's place beside `anchor` (the ⓘ), relative to the board's top-left corner, or null when no side has room.
 * Right of the ⓘ, else left, else below, else above; a side fits only when the whole panel lies inside both the board
 * and the window (`view`), 8px clear of their edges. Along the side the panel slides to stay inside.
 *   a 900×1200 board at the page's origin, an ⓘ at x 40 y 100 (22×22), a 340×420 panel → {side: "right", left: 70, top: 87}
 *   the same ⓘ at x 860 → {side: "left", left: 512, top: 87}
 *   a 600×300 board → null (the panel is taller than the board): the details open inline instead
 */
export function placePanel(anchor: Box, board: Box, panel: { width: number; height: number }, view: Box): Spot | null {
  // The room: the part of the board the window shows, less the inset all round.
  const x0 = Math.max(board.left, view.left) + INSET;
  const y0 = Math.max(board.top, view.top) + INSET;
  const x1 = Math.min(board.left + board.width, view.left + view.width) - INSET;
  const y1 = Math.min(board.top + board.height, view.top + view.height) - INSET;
  const { width: w, height: h } = panel;
  const middleX = anchor.left + anchor.width / 2;
  const middleY = anchor.top + anchor.height / 2;
  const fits = (left: number, top: number) => left >= x0 && top >= y0 && left + w <= x1 && top + h <= y1;
  const tryAt = (side: Side, left: number, top: number): Spot | null => {
    if (!fits(left, top)) return null;
    return { side, left: left - board.left, top: top - board.top };
  };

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
export function panelWidth(info: Block[]): 340 | 480 {
  const wide = (b: Block): boolean => {
    if (b.type === "chart") return true;
    if (b.type === "table") return !isFacts(b);
    if (b.type === "row" || b.type === "section") return b.children.some(wide);
    return false;
  };
  if (info.some(wide)) return 480;
  return 340;
}

const ACTION_KINDS: ReadonlySet<string> = new Set(["link", "button", "calendar_add"]);

export type DetailsLayout = {
  /** The photos the details start with, drawn as a collage (Collage.tsx). */
  collage?: Photo[];
  body: Block[];
  facts?: [string, string][];
  /** Where the facts sit among the body's blocks: before body[factsAt] (after the body when it is body.length). */
  factsAt?: number;
  actions: Block[];
};

/**
 * How details are laid out, so every panel and peek looks finished without the model saying how:
 * - the photos they start with (images and image blocks before anything else) become the collage;
 * - the first facts table (see isFacts) becomes a label-and-value list where it stood;
 * - the links, buttons and calendar_add they end with become one row of actions;
 * - everything else stays in the model's order.
 *   [images, text, facts table, link, button] → collage (the photos), body [text], facts at 1, actions [link, button]
 *   [text, link, text] → body [text, link, text] (the link isn't at the end), no actions
 */
export function arrangeDetails(info: Block[]): DetailsLayout {
  const kept = [...info];
  // The photos they start with: every images and image block before the first other block.
  const photos: Photo[] = [];
  while (kept.length) {
    const first = kept[0];
    if (first.type === "images") photos.push(...first.images);
    else if (first.type === "image") photos.push(photoOf(first));
    else break;
    kept.shift();
  }
  let collage: Photo[] | undefined;
  if (photos.length) collage = photos;

  // The action row is the run the details end with.
  let start = kept.length;
  while (start > 0 && ACTION_KINDS.has(kept[start - 1].type)) start -= 1;
  const body = kept.slice(0, start);
  const actions = kept.slice(start);

  const layout: DetailsLayout = { body, actions };
  if (collage) layout.collage = collage;
  const at = body.findIndex(isFacts);
  if (at < 0) return layout;
  const [table] = body.splice(at, 1);
  const rows = table.type === "table" ? table.rows : [];
  layout.facts = rows.map(([label, value]) => [label ?? "", value ?? ""] as [string, string]);
  layout.factsAt = at;
  return layout;
}

/** An image block as one photo of the collage: {url, caption: "Falls"} → {url, caption: "Falls"} */
function photoOf(image: Extract<Block, { type: "image" }>): Photo {
  const photo: Photo = { url: image.url };
  if (image.caption) photo.caption = image.caption;
  return photo;
}

/** What a screen reader hears for an ⓘ: "Details: Kempty Falls"; untitled details ("Details") say it once. */
export function detailsLabel(title: string): string {
  if (title === "Details") return title;
  return `Details: ${title}`;
}
