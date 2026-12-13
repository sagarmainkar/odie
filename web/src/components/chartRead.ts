// Reading the chart kinds that don't fit parseChart's x-and-series shape (ChartBlock.tsx): a scatter's and a
// waterfall's points, a range's windows, a gauge's one number, a box plot's groups of raw numbers and a treemap's
// weights and moves; and the extra fields a bullet, a bubble and a histogram read. Each returns a ChartSpec ready to
// draw, or null when nothing can be drawn (the caller then shows the text instead).
import { chartKind, isFiniteNumber, maxSeries, scatterPoints, waterfallBars, type ChartKind, type ChartPoint,
  type ChartSeries, type ChartSpan, type ChartSpec } from "./chartData";

// A scatter keeps up to 200 points a series: a longer list is a table, not a picture.
const SCATTER_POINTS = 200;
const LABEL_MAX = 40;

/** The kinds whose shape is their own, read here instead of from x and series. */
const OWN_SHAPES: ChartKind[] = ["scatter", "waterfall", "range", "gauge", "box", "treemap"];

/** Whether a kind is read by readOwnShape instead of parseChart's x-and-series reading.
 *  "scatter" → true (points, no x);  "gauge" → true (one number);  "funnel" → false (x and one series);  "line" → false */
export function hasOwnShape(kind: ChartKind): boolean {
  return OWN_SHAPES.includes(kind);
}

/** A finite number, or null. 42 → 42;  "42" → null */
function num(v: unknown): number | null {
  if (isFiniteNumber(v)) return v;
  return null;
}

/** Trimmed text cut to `max`, or undefined when it isn't text or is blank. */
function text(v: unknown, max = LABEL_MAX): string | undefined {
  if (typeof v !== "string") return undefined;
  const trimmed = v.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

/** What every chart carries whatever its kind: title, unit, source, and the figure and tone switches. */
export function specOf(d: any, type: ChartKind, x: (string | number)[], series: ChartSeries[], unit: unknown): ChartSpec {
  const spec: ChartSpec = { type, title: typeof d.title === "string" ? d.title : undefined, x, series,
    unit: typeof unit === "string" ? unit : undefined, source: typeof d.source === "string" ? d.source : undefined };
  if (typeof d.figure === "boolean") spec.figure = d.figure;
  if (d.tone === "change") spec.tone = "change";
  return spec;
}

/**
 * A chart of one of the own-shape kinds (hasOwnShape) → its spec, or null when there is nothing to draw.
 *   {kind: "scatter", series: [{name: "Cars", points: [{x: 62, y: 1.2, label: "Maruti 800"}]}]} → one dot
 *   {kind: "waterfall", series: [{points: [{label: "Revenue", value: 120, total: true}, {label: "Returns", value: -8}]}]}
 *   → x ["Revenue", "Returns"], the points as read
 *   {kind: "range", x: ["Mon"], series: [{low: [18], high: [34], now: [26]}]} → one window 18–34 with its dot at 26
 *   {kind: "gauge", series: [{data: [68]}], max: 100, target: 75} → one value on a 0-100 scale
 *   {kind: "box", x: ["A"], series: [{data: [1, 2, 3]}]} → one group of three values
 *   {kind: "heatmap", x: ["IT", "Banks"], series: [{data: [30, 40]}], change: [1.8, -2.3]} → a treemap coloured by move
 */
export function readOwnShape(d: any, type: ChartKind): ChartSpec | null {
  if (type === "scatter") return readScatter(d);
  if (type === "waterfall") return readWaterfall(d);
  if (type === "range") return readRange(d);
  if (type === "gauge") return readGauge(d);
  if (type === "box") return readBox(d);
  if (type === "treemap") return readTreemap(d);
  return null;
}

/** The series a point chart reads: `series` as written, or the chart's own `points` as its first series' points
 *  (models write either). {points: [p]} → [{points: [p]}];  {series: [{points: [p]}]} → as written */
function pointSeries(d: any): any[] {
  const written: any[] = Array.isArray(d.series) ? d.series.filter((s: any) => s && typeof s === "object") : [];
  if (!Array.isArray(d.points)) return written;
  const first = written[0] ?? {};
  if (Array.isArray(first.points)) return written;
  return [{ ...first, points: d.points }, ...written.slice(1)];
}

/** A scatter: up to two series of points, each point with a number along the bottom (x) and up the side (y). A point
 *  without an x has no place and is dropped; one without a y stays, unknown and undrawn. x labels aren't read. */
function readScatter(d: any): ChartSpec | null {
  const series: ChartSeries[] = pointSeries(d).slice(0, maxSeries("scatter")).map((s: any) => {
    const raw: any[] = Array.isArray(s.points) ? s.points.slice(0, SCATTER_POINTS) : [];
    const points: ChartPoint[] = [];
    for (const p of raw) {
      const x = num(p?.x);
      if (x === null) continue;
      points.push(clean({ x, y: num(p?.y), label: text(p?.label) }));
    }
    return { name: text(s.name, 60), data: [], points };
  });
  if (!scatterPoints(series).length) return null;
  return specOf(d, "scatter", [], series, d.unit);
}

/** A waterfall: one series of points, each a labelled step (value) or a total (total: true only). The x labels are the
 *  points' labels ("Step 3" / "Total 3" when a point has none). Nothing drawable (no value, no total): null. */
function readWaterfall(d: any): ChartSpec | null {
  const first = pointSeries(d)[0];
  const raw: any[] = Array.isArray(first?.points) ? first.points : [];
  const points: ChartPoint[] = raw
    .filter((p) => p && typeof p === "object" && !Array.isArray(p))
    .map((p) => clean({ label: text(p.label), value: num(p.value), total: p.total === true ? true : undefined }));
  if (waterfallBars(points).every((bar) => bar === null)) return null;
  const x = points.map((p, i) => {
    if (p.label) return p.label;
    if (p.total) return `Total ${i + 1}`;
    return `Step ${i + 1}`;
  });
  return specOf(d, "waterfall", x, [{ name: text(first.name, 60), data: [], points }], d.unit);
}

/** A range: one series holding a window per x label, written as low/high/now lists keyed to x, or as points
 *  {label, low, high, now} (their labels then name the x axis). A window's ends are read lower first; a window missing
 *  an end is unknown, its dot may still be there.
 *    x ["Mon"], [{low: [34], high: [18]}] → window 18–34;  [{points: [{label: "Mon", low: 18, high: 34}]}] → x ["Mon"] */
function readRange(d: any): ChartSpec | null {
  const s = pointSeries(d)[0];
  if (!s) return null;
  const listed = Array.isArray(s.low) || Array.isArray(s.high);
  const points: any[] | null = !listed && Array.isArray(s.points) ? s.points : null;
  let x: string[] = Array.isArray(d.x) ? d.x.map(String) : [];
  if (points && !x.length) {
    x = points.map((p, i) => {
      const label = p && typeof p === "object" ? p.label ?? p.x : undefined;
      if (label === undefined || label === null) return `Point ${i + 1}`;
      return String(label);
    });
  }
  if (!x.length) return null;
  const at = (list: unknown, i: number) => (Array.isArray(list) ? num(list[i]) : null);
  const span: ChartSpan[] = x.map((_, i) => {
    const p = points?.[i];
    const a = points ? num(p?.low) : at(s.low, i);
    const b = points ? num(p?.high) : at(s.high, i);
    const now = points ? num(p?.now) : at(s.now, i);
    if (a === null || b === null) return { low: null, high: null, now };
    if (a <= b) return { low: a, high: b, now };
    return { low: b, high: a, now };
  });
  const data = span.map((w) => (w.low !== null && w.high !== null ? (w.low + w.high) / 2 : w.now));
  if (data.every((v) => v === null)) return null;
  const series: ChartSeries = { name: text(s.name, 60), data, unit: text(s.unit, 20), right: false, span };
  return specOf(d, "range", x, [series], d.unit);
}

/** A gauge: the first number of the first series, on a scale from min (default 0) to max (default 100), with an
 *  optional target and bands. No number: null. */
function readGauge(d: any): ChartSpec | null {
  const first = Array.isArray(d.series) ? d.series[0] : null;
  const data: unknown[] = Array.isArray(first?.data) ? first.data : [];
  const value = data.map(num).find((v) => v !== null) ?? null;
  if (value === null) return null;
  const spec = specOf(d, "gauge", [], [{ name: text(first.name, 60), data: [value] }], d.unit);
  readScale(d, spec);
  return spec;
}

/** A box plot: one series per group (up to 8), each holding that group's raw numbers. x names the groups (a series'
 *  own name stands in, then "Group N"). A group with no number is dropped; no group left: null. */
function readBox(d: any): ChartSpec | null {
  const labels: string[] = Array.isArray(d.x) ? d.x.map(String) : [];
  const written: any[] = Array.isArray(d.series) ? d.series : [];
  const groups: { label: string; series: ChartSeries }[] = [];
  written.forEach((s, k) => {
    if (!s || !Array.isArray(s.data)) return;
    const values = s.data.map(num).filter((v: number | null): v is number => v !== null);
    if (!values.length) return;
    const name = text(s.name, 60);
    const label = labels[k] ?? name ?? `Group ${groups.length + 1}`;
    groups.push({ label, series: { name, data: values } });
  });
  const kept = groups.slice(0, maxSeries("box"));
  if (!kept.length) return null;
  return specOf(d, "box", kept.map((g) => g.label), kept.map((g) => g.series), d.unit);
}

/**
 * A treemap, which a heatmap is the same thing as: tile size from the first series (the weight), colour from `change`,
 * one signed move per x label. With no weight the size is the absolute move. Written as kind "heatmap" with a signed
 * first series and no `change`, that series IS the change.
 *   {kind: "heatmap", x: ["IT", "Banks"], series: [{data: [30, 40]}], change: [1.8, -2.3]} → weights and moves
 *   {kind: "treemap", x: ["A", "B"], change: [-4, 1]} → sized by the move: weights [4, 1], sizeBy "move"
 * No positive size at all: null.
 */
function readTreemap(d: any): ChartSpec | null {
  const x: string[] = Array.isArray(d.x) ? d.x.map(String) : [];
  if (!x.length) return null;
  const written: any[] = Array.isArray(d.series) ? d.series : [];
  const first = written.find((s) => s && Array.isArray(s.data));
  let weights: (number | null)[] | null = x.map((_, i) => num(first?.data?.[i]));
  let change: (number | null)[] | null = Array.isArray(d.change) ? x.map((_, i) => num(d.change[i])) : null;
  if (change && !change.some((v) => v !== null)) change = null;
  const namedHeatmap = String(d.kind ?? d.type ?? "").toLowerCase().replace(/[\s_-]/g, "") === "heatmap";
  if (!change && namedHeatmap && weights.some((v) => v !== null && v < 0)) {
    change = weights;  // a signed series under the heatmap name is the move itself
    weights = null;
  }
  let sizeBy: "move" | undefined;
  const hasWeight = weights !== null && weights.some((v) => v !== null && v > 0);
  if (change && !hasWeight) {
    weights = change.map((v) => (v === null ? null : Math.abs(v)));
    sizeBy = "move";
  }
  if (!weights || !weights.some((v) => v !== null && v > 0)) return null;
  const spec = specOf(d, "treemap", x, [{ name: text(first?.name, 60), data: weights }], d.unit);
  if (change) {
    spec.change = change;
    spec.changeUnit = changeUnitOf(d, sizeBy);
    if (sizeBy) spec.sizeBy = sizeBy;
  }
  return spec;
}

/** The unit a treemap's moves are written in: changeUnit when given; when the tiles are sized by the move, the
 *  chart's own unit; else "%".  {changeUnit: "pts"} → "pts";  sized by move, {unit: "₹"} → "₹";  {} → "%" */
function changeUnitOf(d: any, sizeBy: "move" | undefined): string {
  if (typeof d.changeUnit === "string") return d.changeUnit;
  if (sizeBy && typeof d.unit === "string") return d.unit;
  return "%";
}

/** A bullet's or a gauge's scale: numeric min, max and target, and the band ends behind the track. */
export function readScale(d: any, spec: ChartSpec): void {
  for (const key of ["min", "max", "target"] as const) {
    const value = num(d[key]);
    if (value !== null) spec[key] = value;
  }
  if (Array.isArray(d.bands)) {
    const bands = d.bands.map(num).filter((b: number | null): b is number => b !== null);
    if (bands.length) spec.bands = bands;
  }
}

/** A bubble's names, one per x label (an x of words names them already), and its axis names. */
export function readBubbleNames(d: any, spec: ChartSpec): void {
  if (Array.isArray(d.labels)) {
    const names = spec.x.map((_, i) => text(d.labels[i]) ?? "");
    if (names.some(Boolean)) spec.labels = names;
  }
  const xLabel = text(d.xLabel);
  const yLabel = text(d.yLabel);
  if (xLabel) spec.xLabel = xLabel;
  if (yLabel) spec.yLabel = yLabel;
}

/** A value as a series of the given kind reads it: a histogram counts, so a negative count is a gap; any other kind
 *  keeps the number.  ("histogram", -3) → null;  ("histogram", 0) → 0;  ("bar", -3) → -3;  ("bar", "x") → null */
export function seriesValue(kind: ChartKind, v: unknown): number | null {
  const n = num(v);
  if (n !== null && kind === "histogram" && n < 0) return null;
  return n;
}

/** The kind a chart fence or block names: a chart block keeps it in `kind`, a fence in `type`. */
export function kindOf(d: any): ChartKind {
  const name = d.type === "chart" ? d.kind : d.type;
  return chartKind(name);
}

function clean<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}
