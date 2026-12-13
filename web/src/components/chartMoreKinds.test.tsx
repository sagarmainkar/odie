// The chart kinds added on 2026-12-13 from the sister project (scatter, waterfall, histogram, range, gauge, bullet,
// funnel, pareto, radar, control, bubble, box, treemap / heatmap): how each reads (as a model writes it, sloppily, and
// broken), their sums, and that each draws an svg of its own.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readBlocks } from "../blocks/parse";
import { ChartBlock, parseChart } from "./ChartBlock";
import { binTotals, bubbleNames, chartKind, fmtSpan, scatterPoints, waterfallBars, type ChartSpec } from "./chartData";
import { cutLabel, waterfallValue } from "./pointLayout";
import { quantile, treemapLayout } from "./statLayout";

const chart = (json: unknown) => parseChart(JSON.stringify(json));
const draw = (spec: ChartSpec) => renderToStaticMarkup(<ChartBlock spec={spec} />);

// One example of each new kind, as the catalogue gives it (odie/blocks/catalog.json chart_kinds).
const EXAMPLES: any[] = [
  {"type": "chart", "kind": "scatter", "title": "Price against mileage", "unit": "₹L", "series": [{"name": "Hatchbacks", "points": [{"x": 24, "y": 5.6, "label": "Swift"}, {"x": 21, "y": 7.1, "label": "i20"}, {"x": 26, "y": 4.3, "label": "Alto"}]}]},
  {"type": "chart", "kind": "waterfall", "title": "Revenue to profit", "unit": "₹Cr", "series": [{"points": [{"label": "Revenue", "value": 120, "total": true}, {"label": "Costs", "value": -70}, {"label": "Tax", "value": -12}, {"label": "Other income", "value": 6}, {"label": "Profit", "total": true}]}]},
  {"type": "chart", "kind": "histogram", "title": "Delivery times", "unit": "min", "x": ["0-15", "15-30", "30-45", "45-60", "60+"], "series": [{"name": "Orders", "data": [4, 18, 11, 5, 2]}]},
  {"type": "chart", "kind": "range", "title": "Temperature this week", "unit": "°C", "x": ["Mon", "Tue", "Wed", "Thu"], "series": [{"name": "Low to high", "low": [18, 19, 17, 20], "high": [31, 33, 30, 34], "now": [26, 29, 24, 33]}]},
  {"type": "chart", "kind": "gauge", "title": "Savings goal", "unit": "%", "series": [{"data": [68]}], "min": 0, "max": 100, "target": 75},
  {"type": "chart", "kind": "bullet", "title": "Budget used", "unit": "₹", "x": ["Food", "Travel", "Fun"], "series": [{"name": "Spent", "data": [7200, 2100, 3900]}, {"name": "Budget", "data": [8000, 4000, 3000]}]},
  {"type": "chart", "kind": "funnel", "title": "Sign-ups", "x": ["Visits", "Sign-ups", "Paid"], "series": [{"name": "People", "data": [1000, 200, 40]}]},
  {"type": "chart", "kind": "pareto", "title": "Why orders came back", "x": ["Late", "Damaged", "Wrong item", "Other"], "series": [{"name": "Returns", "data": [50, 30, 12, 8]}]},
  {"type": "chart", "kind": "radar", "title": "Phones compared", "x": ["Camera", "Battery", "Screen", "Speed", "Price"], "series": [{"name": "Pixel 10a", "data": [9, 7, 8, 7, 7]}, {"name": "Galaxy A76", "data": [7, 9, 8, 6, 8]}]},
  {"type": "chart", "kind": "control", "title": "Morning commute", "unit": "min", "x": ["Mon", "Tue", "Wed", "Thu", "Fri", "Mon", "Tue", "Wed"], "series": [{"name": "Minutes", "data": [32, 35, 31, 34, 33, 36, 30, 34]}]},
  {"type": "chart", "kind": "bubble", "title": "Funds: risk and return", "xLabel": "Risk", "x": [8, 12, 18], "labels": ["Debt", "Hybrid", "Small cap"], "series": [{"name": "Return %", "data": [7, 11, 19]}, {"name": "Size ₹Cr", "data": [500, 1200, 300]}]},
  {"type": "chart", "kind": "box", "title": "Commute by route", "unit": "min", "x": ["Ring road", "Old city"], "series": [{"data": [28, 31, 33, 35, 36, 42]}, {"data": [24, 26, 30, 38, 45, 51]}]},
  {"type": "chart", "kind": "heatmap", "title": "Sectors today", "x": ["IT", "Banks", "Auto", "Pharma"], "series": [{"name": "Weight %", "data": [30, 40, 20, 10]}], "change": [1.8, -2.3, 0.4, -0.6]}
];

describe("the new chart kinds", () => {
  it("reads each example as its own kind, through the blocks parser, with nothing dropped, and draws it", () => {
    for (const example of EXAMPLES) {
      const out = readBlocks(JSON.stringify([example]))!;
      expect(out.dropped, example.kind).toEqual([]);
      const block = out.blocks[0];
      const kind = chartKind(example.kind);
      expect(block.type === "chart" && block.spec.type, example.kind).toBe(kind);
      const html = draw((block as { spec: ChartSpec }).spec);
      expect(html, example.kind).toContain("<svg");
      expect(html, example.kind).toContain('role="img"');
    }
  });
  it("knows the aliases models write", () => {
    expect(["heatmap", "hist", "dial", "speedometer", "bullet graph", "floating_bar"].map(chartKind))
      .toEqual(["treemap", "histogram", "gauge", "gauge", "bullet", "range"]);
  });
});

describe("scatter", () => {
  it("drops a point with no x, keeps one with no y undrawn, and takes points written on the chart itself", () => {
    const s = chart({ type: "scatter", points: [{ x: 1, y: 2 }, { y: 3 }, { x: 4, y: "?" }] })!;
    expect(s.series[0].points).toEqual([{ x: 1, y: 2 }, { x: 4, y: null }]);
    expect(scatterPoints(s.series)).toHaveLength(1);
  });
  it("is nothing to draw without a point holding both numbers", () => {
    expect(chart({ type: "scatter", series: [{ points: [{ x: 1 }] }] })).toBeNull();
  });
  it("reads its points left to right, then top to bottom", () => {
    const order = scatterPoints([{ data: [], points: [{ x: 62, y: 1.2 }, { x: 9, y: 24.6 }, { x: 30, y: null }] }]);
    expect(order.map((p) => p.x)).toEqual([9, 62]);
  });
});

describe("waterfall", () => {
  it("bridges from an opening total through its steps to a worked-out closing total", () => {
    const bars = waterfallBars([{ value: 120, total: true }, { value: -8 }, { total: true }]);
    expect(bars).toEqual([{ from: 0, to: 120, total: true }, { from: 120, to: 112, total: false }, { from: 0, to: 112, total: true }]);
  });
  it("stops at a step with no number: nothing after it is drawn", () => {
    expect(waterfallBars([{ value: 5 }, { value: null }, { total: true }])).toEqual([{ from: 0, to: 5, total: false }, null, null]);
  });
  it("names unlabelled points by place, and writes a step with its sign", () => {
    const s = chart({ type: "waterfall", series: [{ points: [{ value: 5 }, { value: -2, label: "Fees" }, { total: true }] }] })!;
    expect(s.x).toEqual(["Step 1", "Fees", "Total 3"]);
    expect(waterfallValue({ from: 120, to: 112, total: false })).toBe("-8");
    expect(waterfallValue({ from: 112, to: 117, total: false })).toBe("+5");
  });
  it("cuts a long label at a word", () => {
    expect(cutLabel("Operating costs", 10)).toBe("Operating…");
    expect(cutLabel("Tax", 10)).toBe("Tax");
  });
});

describe("histogram and range", () => {
  it("counts a histogram's bins, a negative count being a gap", () => {
    const s = chart({ type: "histogram", x: ["a", "b", "c"], series: [{ data: [4, -1, 9] }] })!;
    expect(s.series[0].data).toEqual([4, null, 9]);
    expect(binTotals([4, 12, 9, null, 0])).toEqual({ total: 25, tallest: 1 });
  });
  it("reads a range's windows lower end first, from lists or from points", () => {
    const lists = chart({ type: "range", x: ["Mon"], series: [{ low: [34], high: [18], now: [26] }] })!;
    expect(lists.series[0].span).toEqual([{ low: 18, high: 34, now: 26 }]);
    const points = chart({ type: "range", series: [{ points: [{ label: "Tue", low: 19, high: 33 }] }] })!;
    expect(points.x).toEqual(["Tue"]);
    expect(points.series[0].data).toEqual([26]);
    expect(fmtSpan(18, 34, "%")).toBe("18%–34%");
    expect(fmtSpan(null, null)).toBe("–");
  });
});

describe("the stats kinds", () => {
  it("reads a gauge's one number and its scale; no number is nothing to draw", () => {
    const g = chart({ type: "gauge", series: [{ data: ["x", 68] }], max: 100, target: 75, bands: [40, 70, 100] })!;
    expect(g.series[0].data).toEqual([68]);
    expect([g.max, g.target, g.bands]).toEqual([100, 75, [40, 70, 100]]);
    expect(chart({ type: "gauge", series: [{ data: [] }] })).toBeNull();
  });
  it("reads a box plot's groups, dropping a group with no number", () => {
    const b = chart({ type: "box", series: [{ name: "North", data: [1, 2] }, { data: [] }, { data: [3] }] })!;
    expect(b.x).toEqual(["North", "Group 2"]);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });
  it("reads a heatmap's signed series as the move itself, sized by the move", () => {
    const t = chart({ type: "chart", kind: "heatmap", x: ["A", "B"], series: [{ data: [-4, 1] }] })!;
    expect(t.type).toBe("treemap");
    expect(t.change).toEqual([-4, 1]);
    expect(t.series[0].data).toEqual([4, 1]);
    expect(t.sizeBy).toBe("move");
    const tiles = treemapLayout(t, 400).tiles;
    expect(tiles.map((tile) => tile.label)).toEqual(["A", "B"]);
    expect(tiles[0].changeText).toBe("−4%");
  });
  it("names bubbles by their labels, else by word x labels", () => {
    const b = chart({ type: "bubble", x: [1, 5], labels: ["Alpha"], series: [{ data: [10, 30] }] })!;
    expect(bubbleNames(b)).toEqual(["Alpha", undefined]);
    expect(bubbleNames({ ...b, labels: undefined, x: ["Acme", "Beta"] })).toEqual(["Acme", "Beta"]);
  });
  it("reads a bullet's bands and keeps at most two series", () => {
    const b = chart({ type: "bullet", x: ["CPU"], bands: [50, 80], series: [{ data: [68] }, { data: [80] }, { data: [1] }] })!;
    expect(b.series).toHaveLength(2);
    expect(b.bands).toEqual([50, 80]);
  });
});
