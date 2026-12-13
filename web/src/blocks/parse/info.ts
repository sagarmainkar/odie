// Details ("info"): the small blocks an item opens behind its ⓘ. The rules follow hermes-genui's (its core/info.py,
// core/widget_guide/info.md and web/src/core/info/read.ts): 1-6 blocks of a small set of kinds, an optional info_title
// of up to 60 characters, at most 12 items with details in one block and 24 on a board, and never details inside
// details. Items that take `info`: timeline stops, list rows, table rows written as objects, upnext items, calendar
// events, tiles, kpi cards, checklist items, tasks and each photo in images; any other block takes it on the block
// itself (NO_OWN_INFO never does); a chart's points take `point_info`. Lenient like every reader here: what doesn't fit
// is dropped with a note, never shown broken.
import type { Block } from "../parse";
import { clean, firstList, firstText, https, keepFirst, str, type Trail } from "./fields";
import type { ReadChild } from "./containers";

/** The kinds that may sit inside details (hermes's list): anything else is left out, with a note. */
export const INFO_KINDS: ReadonlySet<string> = new Set([
  "images", "image", "text", "heading", "table", "chart", "kpis", "stat", "list", "link", "button", "actions",
  "badge", "callout", "source", "divider", "row", "section", "calendar_add", "person", "quote", "weather",
]);

/** The kinds that never carry details of their own (an item inside one still can). */
export const NO_OWN_INFO: ReadonlySet<string> = new Set([
  "row", "section", "grid", "columns", "tabs", "heading", "text", "divider", "badge",
]);

/** What an item (or a block) says about its details: the blocks, and the short title over them. */
export type ItemInfo = { info?: Block[]; infoTitle?: string };

/** One photo: an https url, its caption and credit, and details of its own. */
export type Photo = { url: string; caption?: string; source?: string } & ItemInfo;
/** A few photos with captions: a strip, or a grid from 4 up (Photos.tsx); first in details, a collage. */
export type ImagesBlock = { type: "images"; title?: string; images: Photo[] } & ItemInfo;

const MAX_BLOCKS = 6;
const TITLE_MAX = 60;
const MAX_PHOTOS = 12;
/** Items of one block that may carry details; past that, their details are left off (the items stay). */
export const MAX_WITH_INFO = 12;
/** Items (and blocks) on one board that may carry details. */
export const MAX_ON_BOARD = 24;
/** Chart points that may carry details. */
const MAX_POINTS = 12;

/** How many details are being read right now. Above zero, a block being read sits inside details, and its own
 *  details are left out: nothing nests. */
let insideInfo = 0;

/** True while the blocks of some details are being read (parse.ts asks, so a row inside details holds only the kinds
 *  details allow). */
export function insideDetails(): boolean {
  return insideInfo > 0;
}

/** Whether a block of this kind may not sit in details; notes it on `here` when so.
 *  "checklist" → true, noted "left out of details: checklist";  "text" → false */
export function leftOutOfDetails(kind: unknown, here: Trail): boolean {
  if (typeof kind === "string" && INFO_KINDS.has(kind)) return false;
  here.drop(`left out of details: ${String(kind)}`);
  return true;
}

/**
 * One list of details → its blocks (up to 6, each of a kind allowed in details), or undefined when nothing is left.
 * Each block is read as at the top level (a row or a section draws), and a section here is never folded: the panel is
 * where it is read.
 *   [{type: "text", text: "Open 9-5"}, {type: "checklist", items: ["a"]}] → [{type: "text", text: "Open 9-5"}], noted
 *   "Open 9-5" (not a list) → undefined, noted "details must be a list of blocks"
 */
function readList(raw: unknown, here: Trail, readChild: ReadChild): Block[] | undefined {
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
      if (leftOutOfDetails(kind, at)) return;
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
 * A block's or an item's `info`: the blocks its ⓘ opens, or undefined. Details inside details are left out whole.
 *   [{type: "text", text: "Open 9-5"}] → [{type: "text", text: "Open 9-5"}];  absent → undefined
 */
export function readInfo(raw: unknown, here: Trail, readChild: ReadChild): Block[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (insideInfo > 0) {
    here.drop("details inside details are left out");
    return undefined;
  }
  return readList(raw, here, readChild);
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
 * A chart's `point_info`: details by x label, up to 12 labels. A label that isn't one of the chart's is dropped, noted.
 *   labels ["Q1", "Q2"], {Q1: [text], Zz: [text]} → {Q1: [text]}, Zz noted "no such x label: Zz"
 * undefined when `raw` is absent or nothing is usable.
 */
export function readPointInfo(raw: unknown, labels: string[], here: Trail, readChild: ReadChild): Record<string, Block[]> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (insideInfo > 0) {
    here.drop("details inside details are left out");
    return undefined;
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    here.drop("point_info must map x labels to lists of blocks");
    return undefined;
  }
  const known = new Set(labels);
  const found: [string, Block[]][] = [];
  for (const [label, list] of Object.entries(raw)) {
    const at = here.at(label);
    if (!known.has(label)) {
      at.drop(`no such x label: ${label}`);
      continue;
    }
    const blocks = readList(list, at, readChild);
    if (blocks) found.push([label, blocks]);
  }
  const kept = keepFirst(found, MAX_POINTS, here, "labels");
  if (!kept.length) return undefined;
  return Object.fromEntries(kept);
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
 * images: real photos with captions. Photos come in `images` (also `photos`), each {url (also `src`; https only),
 * caption (also `alt`, `title`), source (also `credit`)} or a bare https link; up to 12. Each photo may carry details
 * (info), and so may the block. title: optional, over the photos.
 *   {type: "images", images: [{url: "https://a/b.jpg", caption: "Falls", credit: "Wikimedia"}, {url: "http://x"}]}
 *   → {type: "images", images: [{url: "https://a/b.jpg", caption: "Falls", source: "Wikimedia"}]}, noted images.1
 * Dropped: no https photo.
 */
export function readImages(raw: any, here: Trail, readChild: ReadChild): ImagesBlock | null {
  const list = firstList([raw.images, raw.photos]) ?? [];
  const photos: Photo[] = [];
  list.forEach((entry: any, i: number) => {
    const at = here.at("images").at(i);
    if (typeof entry === "string") {
      const url = https(entry);
      if (url) photos.push({ url });
      else at.drop("photo needs an https url");
      return;
    }
    const url = https(entry?.url) ?? https(entry?.src);
    if (!url) {
      at.drop("photo needs an https url");
      return;
    }
    const caption = firstText([entry.caption, entry.alt, entry.title], 120);
    const source = firstText([entry.source, entry.credit], 60);
    photos.push(clean({ url, caption, source, ...readItemInfo(entry, at, readChild) }));
  });
  if (!photos.length) return here.drop("images needs an https photo");
  const images = capDetails(keepFirst(photos, MAX_PHOTOS, here, "photos"), here);
  return clean({ type: "images" as const, title: str(raw.title, 60), images });
}

/**
 * Keeps details on at most 24 items (and blocks) of one board, in reading order; the later ones keep everything but
 * their details, with one note. Walks every block, its items and its containers' children, never into details
 * themselves (nothing nests there). Changes the blocks in place.
 *   a board of 3 timelines with 10 stops with details each → the first 24 stops keep theirs, the last 6 lose them,
 *   noted "kept details on the first 24 items of the board"
 */
export function capBoardDetails(blocks: Block[], here: Trail): void {
  let seen = 0;
  let capped = false;
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (!node || typeof node !== "object") return;
    const holder = node as Record<string, unknown>;
    for (const [key, value] of Object.entries(holder)) {
      if (key === "info" || key === "pointInfo") continue;
      visit(value);
    }
    if (!Array.isArray(holder.info)) return;
    seen++;
    if (seen <= MAX_ON_BOARD) return;
    capped = true;
    delete holder.info;
    delete holder.infoTitle;
  };
  visit(blocks);
  if (capped) here.drop(`kept details on the first ${MAX_ON_BOARD} items of the board`);
}
