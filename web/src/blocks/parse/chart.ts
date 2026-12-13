import { parseChart, type ChartSpec } from "../../components/ChartBlock";
import type { Trail } from "./fields";
import type { ReadChild } from "./containers";
import { readItemInfo, type ItemInfo } from "./info";

export type ChartBlock = { type: "chart"; spec: ChartSpec } & ItemInfo;

/**
 * chart: the chart component's own parser does the work, with the block's `kind` as the chart's type (CHART_KINDS in
 * components/chartData.ts); an unknown kind, or none, draws a line (parseChart has each one's shape).
 *   {type: "chart", kind: "bar", x: ["Q1", "Q2"], series: [{name: "Rev", data: [1, 2]}]}
 *   → {type: "chart", spec: {type: "bar", x: ["Q1", "Q2"], series: [...]}}
 *   {type: "chart", kind: "pie", x: ["Rent", "Food"], series: [{data: [30000, 12000]}]} → a pie of two slices
 * The chart may carry details (info: up to 6 small blocks shown on tap, parse/info.ts), behind an ⓘ on the chart.
 * Dropped: what parseChart can't draw (no x labels or no series, a pie with no positive value …).
 */
export function readChart(raw: any, here: Trail, readChild: ReadChild): ChartBlock | null {
  const spec = parseChart(JSON.stringify({ ...raw, type: raw.kind }));
  if (!spec) return here.drop("chart needs x labels and at least one series");
  return { type: "chart", spec, ...readItemInfo(raw, here, readChild) };
}
