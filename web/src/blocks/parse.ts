// Reading a ```odie-blocks fence: JSON from the model → blocks the app can draw. Each kind has its own reader in
// parse/<kind>.ts, with a comment and a worked example. The rule throughout: never show broken JSON as code; drop what
// doesn't fit and note why (the notes are for the model eval; the app ignores them).
import { readActions, type ActionsBlock } from "./parse/actions";
import {
  readBadge, readBar, readButton, readDivider, readHeading, readImage, readLink, readStat, readText,
  type BadgeBlock, type BarBlock, type ButtonBlock, type DividerBlock, type HeadingBlock, type ImageBlock, type LinkBlock, type StatBlock, type TextBlock,
} from "./parse/atoms";
import { readCallout, type CalloutBlock } from "./parse/callout";
import { readCalculator, type CalculatorBlock } from "./parse/calculator";
import { readChart, type ChartBlock } from "./parse/chart";
import { readChecklist, type ChecklistBlock } from "./parse/checklist";
import { readFlip, type FlipBlock } from "./parse/flip";
import { readForm, type FormBlock } from "./parse/form";
import { readHeatmap, type HeatmapBlock } from "./parse/heatmap";
import { CONTAINER_KINDS, readContainer, type ContainerBlock, type ReadChild } from "./parse/containers";
import {
  capBoardDetails, insideDetails, leftOutOfDetails, NO_OWN_INFO, readImages, readItemInfo, type ImagesBlock,
} from "./parse/info";
import { readCalendar, readCalendarAdd, type CalendarAddBlock, type CalendarBlock } from "./parse/calendar";
import { readPerson, readQuote, readWeather, type PersonBlock, type QuoteBlock, type WeatherBlock } from "./parse/people";
import { readUpNext, type UpNextBlock } from "./parse/upnext";
import { readResult, readSuggestions, readTasks, type ResultBlock, type SuggestionsBlock, type TasksBlock } from "./parse/work";
import { Trail, type Diagnostic } from "./parse/fields";
import { readKpis, type KpisBlock } from "./parse/kpis";
import { readFinishedJson, readJson } from "./parse/lenientJson";
import { readList, readRankedList, type ListBlock } from "./parse/list";
import { readProgress, type ProgressBlock } from "./parse/progress";
import { readSource, type SourceBlock } from "./parse/source";
import { readStreak, type StreakBlock } from "./parse/streak";
import { readTable, type TableBlock } from "./parse/table";
import { readTiles, type TilesBlock } from "./parse/tiles";
import { readTimeline, type TimelineBlock } from "./parse/timeline";

export type { KpiItem } from "./parse/kpis";
export type { TileItem } from "./parse/tiles";
export type { Step } from "./parse/progress";
export type { Day } from "./parse/streak";
export type { FlipCard } from "./parse/flip";
export type { HeatScale } from "./parse/heatmap";
export type { Stop } from "./parse/timeline";
export type { ListItem } from "./parse/list";
export type { Highlight } from "./parse/table";
export type { ChecklistItem } from "./parse/checklist";
export type { CalcInput, CalcOutput } from "./parse/calculator";
export type { FormField, FormOption } from "./parse/form";
export type { Diagnostic } from "./parse/fields";
export type { ItemInfo, Photo } from "./parse/info";
export type { UpNextItem } from "./parse/upnext";
export type { CalendarEvent, CalendarDay } from "./parse/calendar";
export type { SuggestionItem, TaskItem, ResultSource } from "./parse/work";
export type { Tab } from "./parse/containers";

export type Block =
  | ChartBlock | KpisBlock | ActionsBlock | SourceBlock | TilesBlock | ProgressBlock | StreakBlock | TimelineBlock | FlipBlock | HeatmapBlock
  | CalloutBlock | TableBlock | ListBlock | ChecklistBlock | CalculatorBlock | FormBlock
  | HeadingBlock | TextBlock | BadgeBlock | ButtonBlock | LinkBlock | ImageBlock | StatBlock | BarBlock | DividerBlock
  | ImagesBlock | UpNextBlock | CalendarBlock | CalendarAddBlock | WeatherBlock | PersonBlock | QuoteBlock
  | SuggestionsBlock | TasksBlock | ResultBlock | ContainerBlock;

// Every kind that isn't a container, and the function that reads it. A kind missing here is unknown (dropped, noted).
// "ranked", "ranked list" and "ranking" are names models guess for a ranked list when they draw from memory. A kind
// whose items may carry details (info) reads them with readChild, the reader of any one block. images is mostly for
// inside details (a reply's plain photos have their own ```odie-images fence), but in the list it draws too, and its
// photos can carry details. upnext, calendar, calendar_add, weather, person, quote, suggestions, tasks and result came
// from hermes-genui (13 Dec 2026).
const READERS: Record<string, (raw: any, here: Trail, readChild: ReadChild) => Block | null> = {
  chart: readChart, kpis: readKpis, actions: readActions, source: readSource, tiles: readTiles,
  progress: readProgress, streak: readStreak, timeline: readTimeline, flip: readFlip, heatmap: readHeatmap,
  callout: readCallout, table: readTable, list: readList, checklist: readChecklist,
  ranked: readRankedList, "ranked list": readRankedList, ranking: readRankedList,
  calculator: readCalculator, form: readForm,
  heading: readHeading, text: readText, badge: readBadge, button: readButton, link: readLink, image: readImage,
  stat: readStat, bar: readBar, divider: readDivider, images: readImages,
  upnext: readUpNext, calendar: readCalendar, calendar_add: readCalendarAdd, weather: readWeather, person: readPerson,
  quote: readQuote, suggestions: readSuggestions, tasks: readTasks, result: readResult,
};

/** Every block kind the app draws, containers included: "chart", "checklist", "callout", …, "row", "section", "grid". */
export const BLOCK_KINDS: string[] = [...Object.keys(READERS), ...CONTAINER_KINDS];

/**
 * The fence's text → its blocks and the notes on what was dropped; null when it isn't JSON (after readJson's mends) or
 * isn't a list (a lone block object is taken as a list of one).
 *   '[{"type":"badge","text":"New"},{"type":"rocket"}]'
 *   → {blocks: [{type: "badge", text: "New"}], dropped: [{path: "1", why: "unknown type \"rocket\""}]}
 */
export function readBlocks(text: string, finished = false): { blocks: Block[]; dropped: Diagnostic[] } | null {
  // a finished fence may be read with the brackets left open at its end closed; one still streaming in may not
  let data = finished ? readFinishedJson(text) : readJson(text);
  if (data === undefined) return null;
  const isLoneBlock = data !== null && typeof data === "object" && !Array.isArray(data) && typeof (data as any).type === "string";
  if (isLoneBlock) data = [data];
  if (!Array.isArray(data)) return null;

  const top = new Trail();
  const blocks: Block[] = [];
  data.forEach((raw, i) => {
    blocks.push(...readOne(raw, top.at(i), 0));
  });
  capBoardDetails(blocks, top);
  return { blocks, dropped: top.dropped };
}

/** Just the blocks (what the app draws); null when the fence isn't a JSON list. Unknown or broken items are skipped. */
export function parseBlocks(text: string, finished = false): Block[] | null {
  const read = readBlocks(text, finished);
  if (!read) return null;
  return read.blocks;
}

/** One item of the fence (or of a container's children) → zero, one or several blocks (a flattened container gives
 *  its children). `depth` counts the containers above it. Inside details only the kinds details allow are read, at any
 *  depth (a row in details holds no checklist either). A block's own details (`info` on the block, the ⓘ in its
 *  corner) are read after its kind's reader; containers, headings, text, dividers and badges take none.
 *    {type: "callout", text: "Carry cash", info: [{type: "text", text: "ATMs close at 8"}]} → the callout, with info
 *    {type: "row", children: [...], info: [...]} → the row, noted "row takes no details of its own" */
function readOne(raw: unknown, here: Trail, depth: number): Block[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    here.drop("not a block object");
    return [];
  }
  const kind = (raw as any).type;
  if (insideDetails() && leftOutOfDetails(kind, here)) return [];
  let blocks: Block[];
  if (CONTAINER_KINDS.includes(kind)) {
    blocks = readContainer(raw, here, depth, readOne);
  } else {
    const read = READERS[kind];
    if (!read) {
      here.drop(`unknown type "${kind}"`);
      return [];
    }
    const block = read(raw, here, readOne);
    blocks = block ? [block] : [];
  }
  const hasOwnInfo = (raw as any).info !== undefined && (raw as any).info !== null;
  if (hasOwnInfo && NO_OWN_INFO.has(kind)) {
    here.at("info").drop(`${kind} takes no details of its own`);
  } else if (hasOwnInfo && blocks.length === 1) {
    Object.assign(blocks[0], readItemInfo(raw, here, readOne));
  }
  return blocks;
}

/** The blocks a container holds, for code that walks every block: a row's, section's, grid's or columns' children,
 *  and every tab's blocks in order; none for any other block (details are not walked: they hold no calculator).
 *  {type: "tabs", tabs: [{label: "A", children: [x]}, {label: "B", children: [y]}]} → [x, y];  a callout → [] */
export function innerBlocks(block: Block): Block[] {
  if (block.type === "tabs") return block.tabs.flatMap((t) => t.children);
  if ("children" in block) return block.children;
  return [];
}

export function formatChange(change: number | null | undefined, unit: "%" | "pt" = "%"): string {
  if (change === null || change === undefined || !isFinite(change)) return "";
  const v = Math.abs(change).toFixed(1);
  const u = unit === "pt" ? " pt" : "%";
  return change > 0 ? `▲ ${v}${u}` : change < 0 ? `▼ ${v}${u}` : `${v}${u}`;
}

/** Money in a currency + scale unit ("₹Cr", "$M", "€B", or just "₹"); null for any other unit. ₹ uses Indian grouping. */
export function formatAmount(v: number, unit: string | undefined): string | null {
  const m = /^([$₹€£¥])(Cr|K|M|B)?$/.exec(unit ?? "");
  if (!m) return null;
  const [, sym, scale] = m;
  const abs = Math.abs(v);
  const n = abs.toLocaleString(sym === "₹" ? "en-IN" : "en-US", { maximumFractionDigits: abs >= 1000 ? 0 : scale ? 1 : 2 });
  return `${v < 0 ? "-" : ""}${sym}${n}${scale === "Cr" ? " Cr" : scale ?? ""}`;
}
