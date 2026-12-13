// Details (info) on items, and the tabs and columns containers: what is read, and what is dropped with a note.
import { describe, expect, it } from "vitest";
import { readBlocks } from "../parse";

function one(block: unknown) {
  return readBlocks(JSON.stringify([block]))!;
}

const TEXT = { type: "text", text: "Free entry, 8-5" };
const FACTS = { type: "table", columns: ["", ""], rows: [["Entry", "Free"], ["Hours", "08:00-17:00"]] };

describe("details on items", () => {
  it("reads a timeline stop's details and its title, and leaves a stop without them alone", () => {
    const r = one({ type: "timeline", groups: [{ label: "Day 1", items: [
      { time: "10:00", title: "Kempty Falls", info: [TEXT, FACTS], info_title: "About the falls" },
      { time: "13:00", title: "Lunch" }] }] });
    expect(r.dropped).toEqual([]);
    const block = r.blocks[0];
    if (block.type !== "timeline") throw new Error("not a timeline");
    const [falls, lunch] = block.groups[0].items;
    expect(falls.info?.map((b) => b.type)).toEqual(["text", "table"]);
    expect(falls.infoTitle).toBe("About the falls");
    expect(lunch).toEqual({ time: "13:00", title: "Lunch" });
  });

  it("reads details on list rows, tiles, kpi cards and a chart", () => {
    const list = one({ type: "list", items: [{ title: "Hotel Sunrise", value: "₹4,200", info: [TEXT] }] }).blocks[0];
    const tiles = one({ type: "tiles", items: [{ title: "Gion", icon: "moon", info: [TEXT] }, { title: "Arashiyama" }] }).blocks[0];
    const kpis = one({ type: "kpis", items: [{ label: "Revenue", value: 72275, info: [TEXT] }] }).blocks[0];
    const chart = one({ type: "chart", kind: "bar", x: ["Q1", "Q2"], series: [{ data: [1, 2] }], info: [TEXT] }).blocks[0];
    expect(list.type === "list" && list.items[0].info).toEqual([TEXT]);
    expect(tiles.type === "tiles" && tiles.items.map((t) => !!t.info)).toEqual([true, false]);
    expect(kpis.type === "kpis" && kpis.items[0].info).toEqual([TEXT]);
    expect(chart.type === "chart" && chart.info).toEqual([TEXT]);
  });

  it("reads a table row's details from {cells, info}, and from a row keyed by column name", () => {
    const r = one({ type: "table", columns: ["Phone", "Price"], rows: [
      { cells: ["Pixel 10a", "₹44,999"], info: [TEXT] },
      ["Galaxy A76", "₹42,999"],
      { Phone: "Nothing 4", Price: "₹39,999", info: [TEXT], info_title: "Nothing Phone (4)" }] });
    expect(r.dropped).toEqual([]);
    const table = r.blocks[0];
    if (table.type !== "table") throw new Error("not a table");
    expect(table.rows).toEqual([["Pixel 10a", "₹44,999"], ["Galaxy A76", "₹42,999"], ["Nothing 4", "₹39,999"]]);
    expect(table.rowInfo).toEqual([{ info: [TEXT] }, {}, { info: [TEXT], infoTitle: "Nothing Phone (4)" }]);
  });

  it("keeps a column named info as a cell, and adds no rowInfo when no row has details", () => {
    const r = one({ type: "table", columns: ["Phone", "Info"], rows: [{ Phone: "Pixel", Info: "Dual SIM" }] });
    const table = r.blocks[0];
    expect(table.type === "table" && table.rows).toEqual([["Pixel", "Dual SIM"]]);
    expect(table.type === "table" && table.rowInfo).toBeUndefined();
  });

  it("leaves out kinds that can't sit in details, and details inside details", () => {
    const r = one({ type: "list", items: [{ title: "Hotel", info: [
      { type: "checklist", items: ["a"] },
      { type: "list", items: [{ title: "Room", info: [TEXT] }] }] }] });
    const list = r.blocks[0];
    if (list.type !== "list") throw new Error("not a list");
    const inner = list.items[0].info?.[0];
    expect(inner?.type).toBe("list");
    expect(inner?.type === "list" && inner.items[0].info).toBeUndefined();
    expect(r.dropped).toEqual([
      { path: "0.items.0.info.0", why: "left out of details: checklist" },
      { path: "0.items.0.info.1.items.0.info", why: "details inside details are left out" },
    ]);
  });

  it("keeps 6 blocks, cuts info_title to 60, and drops details that aren't a list", () => {
    const seven = Array.from({ length: 7 }, (_, i) => ({ type: "text", text: `Line ${i}` }));
    const r = one({ type: "list", items: [
      { title: "A", info: seven, info_title: "x".repeat(80) },
      { title: "B", info: "Open late" }] });
    const list = r.blocks[0];
    if (list.type !== "list") throw new Error("not a list");
    expect(list.items[0].info).toHaveLength(6);
    expect(list.items[0].infoTitle).toHaveLength(60);
    expect(list.items[1].info).toBeUndefined();
    expect(r.dropped.map((d) => d.why)).toEqual(["kept the first 6 blocks of 7", "details must be a list of blocks"]);
  });

  it("keeps details on the first 12 items of a block", () => {
    const items = Array.from({ length: 13 }, (_, i) => ({ title: `Stop ${i}`, info: [TEXT] }));
    const r = one({ type: "timeline", groups: [{ label: "Day 1", items: items.slice(0, 7) }, { label: "Day 2", items: items.slice(7) }] });
    const block = r.blocks[0];
    if (block.type !== "timeline") throw new Error("not a timeline");
    const withDetails = block.groups.flatMap((g) => g.items).map((s) => !!s.info);
    expect(withDetails).toEqual([...Array(12).fill(true), false]);
    expect(r.dropped).toEqual([{ path: "0", why: "kept details on the first 12 items" }]);
  });

  it("reads photos in details from https links only, and opens a section there", () => {
    const r = one({ type: "tiles", items: [{ title: "Falls", info: [
      { type: "images", images: [{ url: "https://upload.wikimedia.org/k.jpg", caption: "Cascade" }, { url: "http://x/y.jpg" }, "javascript:alert(1)"] },
      { type: "section", title: "Getting there", collapsed: true, children: [TEXT] }] }] });
    const tiles = r.blocks[0];
    if (tiles.type !== "tiles") throw new Error("not tiles");
    const [photos, section] = tiles.items[0].info!;
    expect(photos).toEqual({ type: "images", images: [{ url: "https://upload.wikimedia.org/k.jpg", caption: "Cascade" }] });
    expect(section.type === "section" && section.collapsed).toBe(false);
  });
});

describe("tabs", () => {
  it("reads 2-6 labelled tabs at the top level, dropping a tab with no label", () => {
    const r = one({ type: "tabs", tabs: [
      { label: "Rent", children: [TEXT] },
      { label: "", children: [TEXT] },
      { label: "Buy", children: [{ type: "stat", label: "EMI", value: 52000, unit: "₹" }] }] });
    expect(r.blocks).toEqual([{ type: "tabs", tabs: [
      { label: "Rent", children: [TEXT] },
      { label: "Buy", children: [{ type: "stat", label: "EMI", value: 52000, unit: "₹", change: null, change_unit: "%" }] }] }]);
    expect(r.dropped).toEqual([{ path: "0.tabs.1", why: "tab needs a label" }]);
  });

  it("draws a tab's section, and keeps at most 6 tabs", () => {
    const tabs = Array.from({ length: 7 }, (_, i) => ({ label: `T${i}`, children: [{ type: "section", title: "S", children: [TEXT] }] }));
    const r = one({ type: "tabs", tabs });
    const block = r.blocks[0];
    if (block.type !== "tabs") throw new Error("not tabs");
    expect(block.tabs).toHaveLength(6);
    expect(block.tabs[0].children[0].type).toBe("section");
    expect(r.dropped).toEqual([{ path: "0", why: "kept the first 6 tabs of 7" }]);
  });

  it("draws the first tab in place inside a container or another tab, and one tab in place", () => {
    const inner = { type: "tabs", tabs: [{ label: "A", children: [TEXT] }, { label: "B", children: [{ type: "divider" }] }] };
    expect(one({ type: "section", title: "S", children: [inner] }).blocks).toEqual([
      { type: "section", title: "S", collapsed: false, children: [TEXT] }]);
    const nested = one({ type: "tabs", tabs: [{ label: "One", children: [inner] }, { label: "Two", children: [TEXT] }] });
    expect(nested.blocks[0].type === "tabs" && nested.blocks[0].tabs[0].children).toEqual([TEXT]);
    expect(one({ type: "tabs", tabs: [{ label: "Only", children: [TEXT] }] }).blocks).toEqual([TEXT]);
  });
});

describe("columns", () => {
  it("holds 2-3 big blocks at the top level, and flattens inside a container", () => {
    const table = { type: "table", columns: ["Q", "Margin"], rows: [["Q2", "34%"]] };
    const r = one({ type: "columns", children: [TEXT, table, TEXT, TEXT] });
    const block = r.blocks[0];
    expect(block.type === "columns" && block.children.map((c) => c.type)).toEqual(["text", "table", "text"]);
    expect(r.dropped).toEqual([{ path: "0", why: "kept the first 3 children of 4" }]);
    const inSection = one({ type: "section", children: [{ type: "columns", children: [TEXT, table] }] }).blocks[0];
    expect(inSection.type === "section" && inSection.children.map((c) => c.type)).toEqual(["text", "table"]);
  });
});
