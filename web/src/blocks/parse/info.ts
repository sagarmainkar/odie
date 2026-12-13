// Details ("info"): the small blocks an item opens behind its ⓘ. A timeline stop, a list row, a table row, a tile and
// a kpi card carry them on the item; a chart carries them on the block. The rules follow hermes-genui's (its
// core/info.py and web/src/core/info/read.ts): 1-6 blocks of a small set of kinds, an optional info_title of up to 60
// characters, at most 12 items with details in one block, and never details inside details. Lenient like every
// reader here: what doesn't fit is dropped with a note, never shown broken.
import type { Block } from "../parse";
import { https, keepFirst, str, firstList, firstText, type Trail } from "./fields";
import type { ReadChild } from "./containers";

/** The kinds that may sit inside details. calendar_add, person, quote and weather from hermes have no kind in Odie. */
export const INFO_KINDS: ReadonlySet<string> = new Set([
  "images", "image", "text", "heading", "table", "chart", "kpis", "stat", "list", "link", "button", "actions",
  "badge", "callout", "source", "divider", "row", "section",
]);

/** What an item (or a chart) says about its details: the blocks, and the short title over them. */
export type ItemInfo = { info?: Block[]; infoTitle?: string };

/** A few photos with captions, only inside details (in a reply they go in their own ```odie-images fence). */
export type ImagesBlock = { type: "images"; images: { url: string; caption?: string }[] };

const MAX_BLOCKS = 6;
const TITLE_MAX = 60;
const MAX_PHOTOS = 6;
/** Items of one block that may carry details; past that, their details are left off (the items stay). */
export const MAX_WITH_INFO = 12;

/** How many details are being read right now. Above zero, a block being read sits inside details, and its own
 *  details are left out: nothing nests. */
let insideInfo = 0;

/** Whether a block of this kind may sit in details; notes it on `here` when not.
 *  "text" -> true;  "checklist" -> false, noted "left out of details: checklist" */
function allowedInDetails(kind: unknown, here: Trail): boolean {
  if (typeof kind === "string" && INFO_KINDS.has(kind)) return true;
  here.drop(`left out of details: ${String(kind)}`);
  return false;
}

/**
 * One list of details → its blocks (up to 6, each of a kind allowed in details), or undefined when nothing is left.
 * Each block is read as at the top level (a row or a section draws), and a section here is never folded: the panel is
 * where it is read. Details inside details are left out whole.
 *   [{type: "text", text: "Open 9-5"}, {type: "checklist", items: ["a"]}] → [{type: "text", text: "Open 9-5"}], noted
 *   "Open 9-5" (not a list) → undefined, noted "details must be a list of blocks"
 */
export function readInfo(raw: unknown, here: Trail, readChild: ReadChild): Block[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (insideInfo > 0) {
    here.drop("details inside details are left out");
    return undefined;
  }
  if (!Array.isArray(raw)) {
    here.drop("details must be a list of blocks");
    return undefined;
  }
  const blocks: Block[] = [];
  insideInfo++;
  try {
    raw.forEach((child, i) => {
      const at = here.at(i);
      const kind = child && typeof child === "object" ? (child as { type?: unknown }).type : undefined;
      if (!allowedInDetails(kind, at)) return;
      blocks.push(...readChild(child, at, 0));
    });
  } finally {
    insideInfo--;
  }
  for (const block of blocks) {
    if (block.type === "section") block.collapsed = false;
  }
  if (!blocks.length) {
    here.drop("details have no block it can draw");
    return undefined;
  }
  return keepFirst(blocks, MAX_BLOCKS, here, "blocks");
}

/**
 * An item's details: `info` (blocks) and `info_title` (cut to 60 characters, kept only with its blocks). `here` is the
 * item's own place; notes land under it at "info".
 *   {title: "Kempty Falls", info: [{type: "text", text: "Free entry"}], info_title: "About the falls"}
 *   → {info: [{type: "text", text: "Free entry"}], infoTitle: "About the falls"};  {title: "Kempty Falls"} → {}
 */
export function readItemInfo(item: any, here: Trail, readChild: ReadChild): ItemInfo {
  if (!item || typeof item !== "object" || item.info === undefined || item.info === null) return {};
  const info = readInfo(item.info, here.at("info"), readChild);
  if (!info) return {};
  const infoTitle = str(item.info_title, TITLE_MAX);
  if (infoTitle) return { info, infoTitle };
  return { info };
}

/**
 * Keeps details on at most 12 items of one block, in order; the later items keep everything but their details, with
 * a note. `items` are the block's items as read (each may carry info).
 *   13 stops with details → the first 12 keep theirs, the 13th loses them, noted "kept details on the first 12 items"
 */
export function capDetails<T extends ItemInfo>(items: T[], here: Trail): T[] {
  let seen = 0;
  let capped = false;
  const out = items.map((item) => {
    if (!item.info) return item;
    seen++;
    if (seen <= MAX_WITH_INFO) return item;
    capped = true;
    const { info: _info, infoTitle: _title, ...rest } = item;
    return rest as T;
  });
  if (capped) here.drop(`kept details on the first ${MAX_WITH_INFO} items`);
  return out;
}

/**
 * images, inside details: a few photos (https only), each with an optional caption. Photos come in `images` (also
 * `photos`), each {url, caption} or a bare https link; up to 6.
 *   {type: "images", images: [{url: "https://a/b.jpg", caption: "Falls"}, {url: "http://x"}]}
 *   → {type: "images", images: [{url: "https://a/b.jpg", caption: "Falls"}]}
 * Dropped: no https photo.
 */
export function readImages(raw: any, here: Trail): ImagesBlock | null {
  const list = firstList([raw.images, raw.photos]) ?? [];
  const images: { url: string; caption?: string }[] = [];
  for (const entry of list) {
    const url = typeof entry === "string" ? https(entry) : https((entry as any)?.url);
    if (!url) continue;
    const caption = typeof entry === "string" ? undefined : firstText([(entry as any).caption, (entry as any).title], 80);
    images.push(caption ? { url, caption } : { url });
  }
  if (!images.length) return here.drop("images needs an https photo");
  return { type: "images", images: keepFirst(images, MAX_PHOTOS, here, "photos") };
}
