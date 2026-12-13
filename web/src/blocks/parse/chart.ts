import { parseChart, type ChartSpec } from "../../components/ChartBlock";
import type { Trail } from "./fields";
import type { ReadChild } from "./containers";
import { readPointInfo, type ItemInfo } from "./info";
import type { Block } from "../parse";

/** pointInfo: details by x label, what that label's ⓘ under the chart opens. */
export type ChartBlock = { type: "chart"; spec: ChartSpec; pointInfo?: Record<string, Block[]> } & ItemInfo;

/**
 * chart: the chart component's own parser does the work, with the block's `kind` as the chart's type (CHART_KINDS in
 * components/chartData.ts); an unknown kind, or none, draws a line (parseChart has each one's shape).
 *   {type: "chart", kind: "bar", x: ["Q1", "Q2"], series: [{name: "Rev", data: [1, 2]}]}
 *   → {type: "chart", spec: {type: "bar", x: ["Q1", "Q2"], series: [...]}}
 *   {type: "chart", kind: "pie", x: ["Rent", "Food"], series: [{data: [30000, 12000]}]} → a pie of two slices
 * The chart may carry details on the block (info, read for every block in parse.ts), behind an ⓘ on the chart, and
 * its points may too: point_info {"<x label>": [blocks]}, up to 12 of its own x labels.
 *   {..., x: ["Day 1", "Day 2"], point_info: {"Day 1": [{type: "text", text: "Taxi ₹2,500"}]}}
 *   → pointInfo {"Day 1": [{type: "text", text: "Taxi ₹2,500"}]}
 * Dropped: what parseChart can't draw (no x labels or no series, a pie with no positive value …).
 */
export function readChart(raw: any, here: Trail, readChild: ReadChild): ChartBlock | null {
  const spec = parseChart(JSON.stringify({ ...raw, type: raw.kind }));
  if (!spec) return here.drop("chart needs x labels and at least one series");
  const block: ChartBlock = { type: "chart", spec };
  const labels = spec.x.map(String);
  const pointInfo = readPointInfo(raw.point_info, labels, here.at("point_info"), readChild);
  if (pointInfo) block.pointInfo = pointInfo;
  return block;
}
