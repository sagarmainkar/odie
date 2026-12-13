// Containers: row, section, grid, columns and tabs hold other blocks. Nesting goes one level deep: a top-level
// container may hold a row or a grid, and nothing deeper. Anything deeper is flattened (its children drawn in its
// place), never dropped. Tabs go at the top level only, and each tab's blocks are read as if at the top level.
import type { Block } from "../parse";
import { clean, firstList, firstText, keepFirst, type Trail } from "./fields";

export type RowBlock = { type: "row"; children: Block[] };
export type SectionBlock = { type: "section"; title?: string; collapsed: boolean; children: Block[] };
export type GridBlock = { type: "grid"; children: Block[] };
export type ColumnsBlock = { type: "columns"; children: Block[] };
export type Tab = { label: string; children: Block[] };
export type TabsBlock = { type: "tabs"; tabs: Tab[] };
export type ContainerBlock = RowBlock | SectionBlock | GridBlock | ColumnsBlock | TabsBlock;

export const CONTAINER_KINDS = ["row", "section", "grid", "columns", "tabs"];

// Blocks too wide to sit side by side: a row holding one of these is drawn as a plain stack instead.
const WIDE_KINDS = ["chart", "tiles", "timeline", "progress", "streak", "flip", "heatmap", "table", "list", "checklist", "calculator", "section", "grid", "columns"];

const MAX_IN_ROW = 3;
const MAX_IN_GRID = 6;
const MAX_IN_COLUMNS = 3;
const MAX_TABS = 6;
const TAB_LABEL_MAX = 30;

/** Reads one item of a container's children into blocks (a flattened container gives several). Passed in by
 *  parse.ts so this file doesn't import it back. `depth` counts the containers above the item. */
export type ReadChild = (raw: unknown, here: Trail, depth: number) => Block[];

/**
 * A row, section, grid or columns → the container block, or its children in its place (flattened), or nothing (tabs:
 * readTabs below).
 * Children are in `children` (also `items`, `blocks`, `content`); each child is read like a top-level block.
 * - depth 0 (top level): any container is drawn.
 * - depth 1 (inside a container): a row or grid is drawn; a section is flattened into a heading (its title) and its
 *   children, and columns into their children.
 * - depth 2 or more: every container is flattened.
 * - A row holding a wide block (a table, a chart…) is flattened; a row or grid with one child is just that child.
 * - At most 3 children in a row or columns and 6 in a grid (the rest dropped, with a note). An empty container is
 *   dropped. columns hold big blocks (a chart beside a table) side by side; a row only small ones.
 * - section: title (optional; also `label`), collapsed: true makes it an accordion closed by default.
 * Example at the top level:
 *   {type: "section", title: "Picks", children: [{type: "badge", text: "New"}, {type: "section", title: "More", children: [{type: "divider"}]}]}
 *   → [{type: "section", title: "Picks", collapsed: false, children: [{type: "badge", text: "New"}, {type: "heading", text: "More"}, {type: "divider"}]}]
 */
export function readContainer(raw: any, here: Trail, depth: number, readChild: ReadChild): Block[] {
  const kind: string = raw.type;
  if (kind === "tabs") return readTabs(raw, here, depth, readChild, false);
  const list = firstList([raw.children, raw.items, raw.blocks, raw.content]) ?? [];

  // Too deep? Then this container won't be drawn: its children take its place, at its depth.
  const deepestAllowed = kind === "section" || kind === "columns" ? 0 : 1;
  const flatten = depth > deepestAllowed;
  const childDepth = flatten ? depth : depth + 1;

  let children: Block[] = [];
  list.forEach((child, i) => {
    children.push(...readChild(child, here.at("children").at(i), childDepth));
  });
  if (!children.length) {
    here.drop(`${kind} has no children it can draw`);
    return [];
  }

  // A section's title is kept: on the drawn section, or as a heading when the section is flattened.
  const title = firstText([raw.title, raw.label], 60);
  if (flatten) {
    here.drop(`${kind} nested too deep; drawn in place`);
    if (kind === "section" && title) return [{ type: "heading", text: title }, ...children];
    return children;
  }

  if (kind === "section") {
    const collapsed = raw.collapsed === true;
    let shownTitle = title;
    if (!shownTitle && collapsed) shownTitle = "Details";  // a closed accordion needs something to tap
    return [clean({ type: "section" as const, title: shownTitle, collapsed, children })];
  }

  if (kind === "columns") {
    if (children.length === 1) return children;
    return [{ type: "columns", children: keepFirst(children, MAX_IN_COLUMNS, here, "children") }];
  }

  // Row and grid from here on.
  const wide = children.find((b) => WIDE_KINDS.includes(b.type));
  if (kind === "row" && wide) {
    here.drop(`a ${wide.type} can't sit in a row; drawn as a stack`);
    return children;
  }
  if (children.length === 1) return children;
  if (kind === "row") {
    children = keepFirst(children, MAX_IN_ROW, here, "children");
    return [{ type: "row", children }];
  }
  children = keepFirst(children, MAX_IN_GRID, here, "children");
  return [{ type: "grid", children }];
}

/**
 * tabs → the tabs block, or one tab's blocks in its place, or nothing.
 * - tabs (also `items`): [{label (also `title`; cut to 30), children (also `items`, `blocks`, `content`)}]. Each tab's
 *   blocks are read as if at the top level, so a section or columns work inside one.
 * - A tab with no label, or with nothing it can draw, is dropped (noted). At most 6 tabs (the rest noted).
 * - One usable tab left: its blocks are drawn in place. None: the tabs are dropped.
 * - Not at the top level (inside a container, or inside another tab): the first usable tab's blocks are drawn in place.
 * Example at the top level:
 *   {type: "tabs", tabs: [{label: "Rent", children: [table]}, {label: "", children: [x]}, {label: "Buy", children: [chart]}]}
 *   → [{type: "tabs", tabs: [{label: "Rent", children: [table]}, {label: "Buy", children: [chart]}]}], noting tabs.1
 *   The same inside a section → [table], noted "tabs go at the top level only; first tab drawn in place".
 */
function readTabs(raw: any, here: Trail, depth: number, readChild: ReadChild, inTab: boolean): Block[] {
  const list = firstList([raw.tabs, raw.items]) ?? [];
  const flatten = depth > 0 || inTab;
  const tabs: Tab[] = [];
  for (let i = 0; i < list.length; i++) {
    const tab = readTab(list[i], here.at("tabs").at(i), depth, readChild);
    if (!tab) continue;
    tabs.push(tab);
    if (flatten) break;  // only the first is drawn, so the rest aren't read
  }
  if (!tabs.length) {
    here.drop("tabs has no tab it can draw");
    return [];
  }
  if (flatten) {
    here.drop("tabs go at the top level only; first tab drawn in place");
    return tabs[0].children;
  }
  if (tabs.length === 1) {
    here.drop("tabs has only one tab; drawn in place");
    return tabs[0].children;
  }
  return [{ type: "tabs", tabs: keepFirst(tabs, MAX_TABS, here, "tabs") }];
}

/** One tab, or null (noted) when it has no label or nothing to draw. Its blocks are read at the tab's own depth (0
 *  at the top level); a tabs block inside it is flattened to its first tab.
 *  {label: "Rent", children: [{type: "text", text: "x"}]} → {label: "Rent", children: [text]};  {label: "Rent"} → null */
function readTab(item: any, here: Trail, depth: number, readChild: ReadChild): Tab | null {
  if (!item || typeof item !== "object" || Array.isArray(item)) return here.drop("tab is not an object");
  const label = firstText([item.label, item.title], TAB_LABEL_MAX);
  if (!label) return here.drop("tab needs a label");
  const list = firstList([item.children, item.items, item.blocks, item.content]) ?? [];
  const children: Block[] = [];
  list.forEach((child: any, i: number) => {
    const at = here.at("children").at(i);
    if (child?.type === "tabs") children.push(...readTabs(child, at, depth, readChild, true));
    else children.push(...readChild(child, at, depth));
  });
  if (!children.length) return here.drop("tab has no children it can draw");
  return { label, children };
}
