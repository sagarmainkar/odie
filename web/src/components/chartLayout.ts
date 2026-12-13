// Where everything goes in an up-and-down chart (line, bar, area, stacked, combo), worked out from the spec and the
// width it has on screen: the plot's edges, where a label or value sits, how wide a column is, which x labels and
// value labels are written, and the labels at the ends of lines. Also what the hover card says at a point.
import { fmt, fmtSpan, partColour, seriesName, type ChartSeries, type ChartSpan, type ChartSpec } from "./chartData";
import { columnLayout, niceTicks, spreadLabels, textWidth, xLabelsShown } from "./chartGeometry";
import { formatChange } from "../blocks/parse";
import type { Tip } from "./ChartTip";

type Scale = { min: number; max: number };

/** A label at the right end of a line: its text, the height of its dot and of its text, and their colours. */
export type EndLabel = { series: number; at: number; text: string; dotY: number; y: number; dot: string; ink: string };

export type XYLayout = {
  W: number; H: number;
  /** The plot's edges: left and right x, top and bottom (base) y. */
  left: number; right: number; top: number; base: number;
  /** Whether each x label owns a column (bars, stacked, combo, histogram, range) rather than a point on a line; the
   *  width of a column's slot and of the bar drawn in it. */
  slotted: boolean; slot: number; bar: number;
  xAt: (i: number) => number; yAt: (v: number) => number;
  /** The y of a value on a series's own scale (a combo's line may use the right one). */
  yOf: (s: ChartSeries) => (v: number) => number;
  xLabels: number[]; valueLabels: boolean; ends: EndLabel[];
  /** The values of the faint gridlines, written on the left (several lines only); empty for none. */
  ticks: number[];
};

const COLUMNS_H = 210, LINES_H = 220;   // the drawing's height in px
const TOP = 10, BOTTOM = 26, VALUE_ROOM = 16, SIDE = 8, COLUMN_EDGE = 4, MAX_END_ROOM = 110;
const MAX_VALUE_LABELS = 12, LINE_LABEL_GAP = 80, END_NAME_MAX = 16, END_NAMES_SHARE = 0.3;
/** The gap between a gridline's value, written on the left, and the plot. */
export const TICK_GAP = 8;

/** Whether a chart is a one-series line coloured by direction from its first value (tone "change").
 *  line, tone "change", one series → true;  the same with two series → false (each keeps its colour);  bar → false */
export function isChangeLine(spec: ChartSpec): boolean {
  return spec.type === "line" && spec.tone === "change" && spec.series.length === 1;
}

/** The first value of a series and the index of its last one, gaps skipped; null and -1 when it has none. */
export function seriesEnds(data: (number | null)[]): { first: number | null; last: number } {
  const first = data.find((v): v is number => v !== null) ?? null;
  let last = data.length - 1;
  while (last >= 0 && data[last] === null) last--;
  return { first, last };
}

/** A series's colour at a value: a change line's green or orange around its start, otherwise its place in the palette.
 *  change line starting at 100: 104 → green, 96 → orange;  any other chart's 2nd series → chart colour 2 */
export function valueColour(spec: ChartSpec, k: number, v: number): string {
  if (!isChangeLine(spec)) return partColour(k);
  const start = seriesEnds(spec.series[0].data).first ?? v;
  return v >= start ? "var(--t-good)" : "var(--t-warn)";
}

/** A series's own unit, else the chart's. */
const unitOf = (spec: ChartSpec, s: ChartSeries) => s.unit ?? spec.unit;

/**
 * The layout for a chart drawn `width` px wide against its scales (chartScales). Columns are 210px high and lines
 * 220px. Bars carry their values on top when there are 12 or fewer (bars x series) and each value fits over its bar.
 * A line ends in its last value (one series) or each series's name (several, when they fit), which takes room on the right.
 * Several lines also get faint gridlines at round values, written on the left, and the scale runs from the lowest to
 * the highest of them, so the gap between the lines reads without hovering.
 *   5 bars at 600px → 96px slots centred, values on top;  53 weekly points → about every 7th x label;
 *   two lines from 0% to 18.5% and -4.2% → gridlines at -10%, 0%, 10%, 20%
 */
export function xyLayout(spec: ChartSpec, width: number, scales: { left: Scale; right: Scale | null }): XYLayout {
  const n = spec.x.length;
  const slotted = spec.type === "bar" || spec.type === "stacked" || spec.type === "combo"
    || spec.type === "histogram" || spec.type === "range";
  const H = slotted ? COLUMNS_H : LINES_H;
  const base = H - BOTTOM;
  const endTexts = spec.type === "line" ? lineEndTexts(spec, width) : [];
  const ticks = gridTicks(spec);
  const tickRoom = ticks.length ? TICK_GAP + Math.max(...ticks.map((t) => textWidth(fmt(t, spec.unit)))) : 0;
  const edge = slotted ? COLUMN_EDGE : SIDE;  // columns run closer to the card's edges than lines
  const left = edge + tickRoom;
  const written = endTexts.filter((e) => e.text);
  const endRoom = written.length ? Math.min(MAX_END_ROOM, 14 + Math.max(...written.map((e) => textWidth(e.text, 11.5)))) : 0;
  const right = width - (endRoom || edge);
  const plotWidth = right - left;

  const perSlot = spec.type === "bar" ? spec.series.length : 1;
  const columns = columnLayout(plotWidth, n, perSlot);
  const xAt = (i: number) => slotted
    ? left + columns.start + columns.slot * (i + 0.5)
    : left + (n === 1 ? plotWidth / 2 : (plotWidth * i) / (n - 1));
  const step = slotted ? columns.slot : n > 1 ? plotWidth / (n - 1) : 0;

  const valueLabels = (spec.type === "bar" || spec.type === "histogram") && n * perSlot <= MAX_VALUE_LABELS
    && spec.series.every((s) => s.data.every((v) => v === null || textWidth(fmt(v, unitOf(spec, s)), 11.5) <= columns.slot / perSlot));
  const top = TOP + (valueLabels ? VALUE_ROOM : 0);
  const scaleY = ({ min, max }: Scale) => (v: number) => top + (base - top) * (1 - (v - min) / (max - min || 1));
  const yAt = scaleY(ticks.length ? { min: ticks[0], max: ticks[ticks.length - 1] } : scales.left);
  const yRight = scales.right ? scaleY(scales.right) : yAt;
  const yOf = (s: ChartSeries) => (s.right ? yRight : yAt);

  const longest = Math.max(...spec.x.map((label) => textWidth(String(label))));
  const minGap = slotted ? longest + 8 : Math.max(LINE_LABEL_GAP, longest + 12);
  const xLabels = xLabelsShown(n, step, minGap);

  const dotYs = endTexts.map((e) => yAt(e.value));
  const textYs = spreadLabels(dotYs, 14, base);
  const placedEnds = endTexts.map((e, j) => ({ series: e.series, at: e.at, text: e.text, dotY: dotYs[j], y: textYs[j],
    dot: valueColour(spec, e.series, e.value), ink: spec.series.length === 1 ? "var(--t-ink)" : partColour(e.series) }));

  return { W: width, H, left, right, top, base, slotted, slot: columns.slot, bar: columns.bar, xAt, yAt, yOf, xLabels, valueLabels,
    ends: placedEnds, ticks };
}

/** The gridline values for a chart with several lines, from its lowest value to its highest, and for a range, from
 *  its lowest window bottom to its highest top or dot (its windows float, with no zero line to stand on); none for
 *  anything else (one line reads from its end label and the hover card; columns stand on zero).
 *    two lines from -4.2 to 18.5 → [-10, 0, 10, 20];  range 18–34 → [15, 20, 25, 30, 35];  one line → [] */
function gridTicks(spec: ChartSpec): number[] {
  const values = gridValues(spec);
  if (!values.length) return [];
  return niceTicks(Math.min(...values), Math.max(...values));
}

/** The values a chart's gridlines must cover: a range's window ends and dots, several lines' values, else none. */
function gridValues(spec: ChartSpec): number[] {
  const known = (v: number | null): v is number => v !== null;
  if (spec.type === "range") return spec.series.flatMap((s) => (s.span ?? []).flatMap((w) => [w.low, w.high, w.now])).filter(known);
  if (spec.type === "line" && spec.series.length >= 2) return spec.series.flatMap((s) => s.data.filter(known));
  return [];
}

// A change line's Start label: its baseline sits 6px above the dashed line or 14px below it; its letters are about 9px
// tall, and below it may reach 6px past the plot's bottom before it meets the x labels.
const START_ABOVE = 6, START_BELOW = 14, LETTER_H = 9, BELOW_ROOM = 6;

/**
 * Where a change line's "Start 23,440" label goes, so the line doesn't run through it: on the side of the dashed
 * start line that the series leaves free under the label (it climbs there → below; it falls or stays flat → above),
 * unless that side is off the drawing. Returns the text's baseline. `points` is the series in drawing units, `from`
 * and `to` the label's x span, `y` the dashed line's height and `base` the plot's bottom.
 *   line at 100, series climbs to 40 under the label → 114 (below);  falls to 160 → 94 (above)
 *   line at 190 with base 194, series climbs → 184 (above: below would sit on the x labels)
 */
export function startLabelY(points: [number, number][], from: number, to: number, y: number, base: number): number {
  const ys = heightsUnder(points, from, to);
  const rise = y - Math.min(y, ...ys);   // how far the series climbs above the start under the label (y grows down)
  const fall = Math.max(y, ...ys) - y;
  const above = y - START_ABOVE;
  const below = y + START_BELOW;
  if (rise > fall) return below <= base + BELOW_ROOM ? below : above;
  return above - LETTER_H >= 0 ? above : below;
}

/** A line's heights between x `from` and `to`: each point there, and where the line crosses either edge.
 *  [[0, 100], [100, 0]] from 10 to 20 → [90, 80] */
function heightsUnder(points: [number, number][], from: number, to: number): number[] {
  const ys: number[] = [];
  points.forEach(([x, y], j) => {
    if (x >= from && x <= to) ys.push(y);
    const next = points[j + 1];
    if (!next) return;
    for (const edge of [from, to]) {
      if (x < edge && next[0] > edge) ys.push(y + ((next[1] - y) * (edge - x)) / (next[0] - x));
    }
  });
  return ys;
}

/**
 * Whether several lines are named at their right ends instead of in a legend under the chart: when every name is
 * 16 letters or fewer and the longest takes at most 30% of the drawing's width, so the lines keep most of the room.
 * One line ends in its value instead, and needs no names.
 *   "TCS", "Infosys" at 560px → true;  "Tata Consultancy Services" → false (a legend);  "Infosys" at 100px → false
 */
export function namesFitAtEnds(spec: ChartSpec, width: number): boolean {
  if (spec.type !== "line" || spec.series.length < 2) return false;
  const names = spec.series.map((_, k) => seriesName(spec.series, k));
  const allShort = names.every((name) => name.length <= END_NAME_MAX);
  const widest = Math.max(...names.map((name) => textWidth(name, 11.5)));
  return allShort && widest <= width * END_NAMES_SHARE;
}

/** What each line ends in: its last value when it is the only series, else its name when names fit there
 *  (namesFitAtEnds), else nothing but its dot (the legend names them). */
function lineEndTexts(spec: ChartSpec, width: number): { series: number; at: number; value: number; text: string }[] {
  const one = spec.series.length === 1;
  const named = namesFitAtEnds(spec, width);
  return spec.series.flatMap((s, k) => {
    const at = seriesEnds(s.data).last;
    if (at < 0) return [];
    const value = s.data[at] as number;
    let text = "";
    if (one) text = fmt(value, unitOf(spec, s));
    else if (named) text = seriesName(spec.series, k);
    return [{ series: k, at, value, text }];
  });
}

/**
 * The hover card at x label i: the label, each series's value there in full (gaps left out), and for a one-series
 * line a note of its change since the start. Bars get no share note: only a pie's slices are parts of a whole.
 *   bars [4213500000, 6320250000] at 0 → "Q1", Revenue 4,213,500,000, no note
 *   line [100, 104.2] at 1 → Value 104.2, "▲ 4.2% since start"
 * A histogram's card is its own bin ("50–100", Count 12); a range's is both ends of the window and where the dot sits
 * ("Mon", Range 18 min–34 min, "now 26 min").
 */
export function xyTip(spec: ChartSpec, i: number, layout: XYLayout): Tip {
  if (spec.type === "histogram") return binTip(spec, i, layout);
  if (spec.type === "range") return spanTip(spec, i, layout);
  const rows: Tip["rows"] = [];
  let y = layout.base;
  let pile = 0;
  spec.series.forEach((s, k) => {
    const v = s.data[i] ?? null;
    if (v === null) return;
    rows.push({ colour: valueColour(spec, k, v), name: seriesName(spec.series, k), value: fmt(v, unitOf(spec, s), { full: true }) });
    pile += Math.max(v, 0);
    y = Math.min(y, layout.yOf(s)(spec.type === "stacked" || spec.type === "area" ? pile : v));
  });
  return { x: layout.xAt(i), y, title: String(spec.x[i]), rows, note: tipNote(spec, i) };
}

function tipNote(spec: ChartSpec, i: number): string | undefined {
  if (spec.series.length !== 1 || spec.type !== "line") return undefined;
  const data = spec.series[0].data;
  const v = data[i] ?? null;
  const start = data.findIndex((d) => d !== null);
  const first = data[start] as number;
  if (v === null || i <= start || first === 0) return undefined;
  return `${formatChange(((v - first) / Math.abs(first)) * 100)} since start`;
}

/** A histogram's card at bin i: the bin's label, its count, and "not counted" where the bin has no count. */
function binTip(spec: ChartSpec, i: number, layout: XYLayout): Tip {
  const s = spec.series[0];
  const v = s.data[i] ?? null;
  const title = String(spec.x[i]);
  if (v === null) return { x: layout.xAt(i), y: layout.base, title, rows: [], note: "not counted" };
  const rows = [{ colour: partColour(0), name: s.name ?? "Count", value: fmt(v, unitOf(spec, s), { full: true }) }];
  return { x: layout.xAt(i), y: layout.yAt(v), title, rows };
}

/** A range's card at x label i: both ends of the window in full, and where the dot sits against them. */
function spanTip(spec: ChartSpec, i: number, layout: XYLayout): Tip {
  const s = spec.series[0];
  const span = s.span?.[i] ?? { low: null, high: null, now: null };
  const unit = unitOf(spec, s);
  const rows: Tip["rows"] = [];
  if (span.low !== null && span.high !== null) {
    rows.push({ colour: partColour(0), name: s.name ?? "Range", value: fmtSpan(span.low, span.high, unit, { full: true }) });
  }
  const ys = [span.high, span.now].flatMap((v) => (v === null ? [] : [layout.yAt(v)]));
  const y = ys.length ? Math.min(...ys) : layout.base;
  return { x: layout.xAt(i), y, title: String(spec.x[i]), rows, note: spanNote(span, unit) };
}

/** The dot read against its window: "now 26 min" inside it, "now 42 min, above the band" outside, alone when the
 *  window is unknown, and "no window" when neither is known.
 *    {18, 34, now 26} → "now 26";  {18, 34, now 42} → "now 42, above the band";  {null, null, null} → "no window" */
function spanNote(span: ChartSpan, unit: string | undefined): string | undefined {
  if (span.now === null) return span.low === null ? "no window" : undefined;
  const now = `now ${fmt(span.now, unit, { full: true })}`;
  if (span.low === null || span.high === null) return now;
  if (span.now < span.low) return `${now}, below the band`;
  if (span.now > span.high) return `${now}, above the band`;
  return now;
}
