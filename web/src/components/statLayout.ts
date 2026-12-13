// Where the marks of the nine "stats" kinds go: gauge, bullet, funnel, pareto, radar, control, bubble, box and
// treemap (a heatmap). Like the up-and-down charts (chartLayout.ts) each is a pure sum of the spec and the width the
// card has on screen: one drawing unit is one px, so circles stay round and text keeps its real size. Colours are
// theme tokens only (the chart palette, --t-good, --t-bad, --t-surface-2 …). Ported from the sister project's
// charts on 2026-12-13.
import { bubbleNames, fmt, isNumeric, partColour, type ChartSpec } from "./chartData";
import { niceTicks, spreadLabels, textWidth, xLabelsShown } from "./chartGeometry";
import { TICK_GAP } from "./chartLayout";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const numbers = (data: (number | null)[]): number[] => data.filter((v): v is number => typeof v === "number" && isFinite(v));
const unitOf = (spec: ChartSpec) => spec.series[0]?.unit ?? spec.unit;

/** A label cut to fit `px` wide, ending in an ellipsis when it was cut. ("Wrong item", 40) → "Wrong…" */
export function clip(text: string, px: number, size = 11): string {
  if (textWidth(text, size) <= px) return text;
  const keep = Math.max(1, Math.floor(px / (size * 0.6)) - 1);
  return keep >= text.length ? text : `${text.slice(0, keep).trimEnd()}…`;
}

/** A move with its sign kept: +1.8%, −2.3%, 0%. Zero has no sign. */
export function signed(v: number, unit?: string): string {
  const word = fmt(Math.abs(v), unit);
  return v > 0 ? `+${word}` : v < 0 ? `−${word}` : word;
}

const widest = (words: string[], size = 11) => words.reduce((w, t) => Math.max(w, textWidth(t, size)), 0);

// --- gauge -----------------------------------------------------------------------------------------------

export type GaugeLayout = {
  W: number; H: number; cx: number; cy: number; R: number; sw: number;
  min: number; max: number; value: number | null; target?: number;
  /** a value's place along the scale, 0 (the low end, on the left) to 1 (the high end, on the right) */
  t: (v: number) => number;
  /** the point at place t along the arc, at radius r from the centre */
  pt: (t: number, r?: number) => [number, number];
  arc: (from: number, to: number) => string;
  minLabel: { x: number; y: number; text: string; anchor: "start" };
  maxLabel: { x: number; y: number; text: string; anchor: "end" };
  bands: { from: number; to: number; tone: string }[];
  bigSize: number;
};

/** The tone of the ith of n bands, worst to best, in theme colours: bad, (warn,) good.
 *  (0 of 3) → bad;  (1 of 3) → warn;  (2 of 3) → good;  (0 of 1) → the chart's first colour */
export function bandTone(i: number, n: number): string {
  if (n <= 1) return partColour(0);
  if (i === 0) return "var(--t-bad)";
  if (i === n - 1) return "var(--t-good)";
  return "var(--t-warn)";
}

/** A half circle that grows with the card (up to 150px of radius), its two ends labelled under the ends of the arc:
 *  the scale's low end on the left, its high end on the right. Bands are drawn only when the board gave them. */
export function gaugeLayout(spec: ChartSpec, W: number): GaugeLayout {
  const raw = spec.series[0]?.data[0] ?? null;
  const value = typeof raw === "number" && isFinite(raw) ? raw : null;
  const min = typeof spec.min === "number" ? spec.min : 0;
  const target = typeof spec.target === "number" ? spec.target : undefined;
  const max = typeof spec.max === "number" && spec.max > min ? spec.max : Math.max(min + 1, value ?? 0, target ?? 0);
  const t = (v: number) => clamp((v - min) / (max - min || 1), 0, 1);
  const sw = clamp(Math.round(Math.min(W / 2, 150) * 0.2), 12, 26);
  const R = Math.max(40, Math.min(W / 2 - sw / 2 - 4, 150));
  const cx = W / 2, cy = Math.round(R + sw / 2 + 6);
  const pt = (at: number, r = R): [number, number] => {
    const a = Math.PI * (1 - at);   // 0 → the left end of the arc, 1 → the right end, 0.5 → the top
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  };
  const arc = (from: number, to: number) => {
    const [x0, y0] = pt(from), [x1, y1] = pt(to);
    // a half circle never holds more than 180 degrees: the large-arc flag is always 0 (1 bends the arc the long way round)
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  const edges = (spec.bands ?? []).map(t);
  const bands = edges.map((to, i) => ({ from: i === 0 ? 0 : edges[i - 1], to, tone: bandTone(i, edges.length) })).filter((b) => b.to > b.from);
  const labelY = cy + sw / 2 + 16;
  return { W, H: labelY + 6, cx, cy, R, sw, min, max, value, target, t, pt, arc, bands,
    bigSize: Math.round(clamp(R * 0.34, 20, 36)),
    minLabel: { x: pt(0)[0] - sw / 2, y: labelY, text: fmt(min, spec.unit), anchor: "start" },
    maxLabel: { x: pt(1)[0] + sw / 2, y: labelY, text: fmt(max, spec.unit), anchor: "end" } };
}

// --- radar -----------------------------------------------------------------------------------------------

export type RadarAxis = { i: number; label: string; x: number; y: number; lx: number; ly: number; anchor: "start" | "middle" | "end" };
export type RadarLayout = {
  W: number; H: number; cx: number; cy: number; R: number; n: number; top: number; niceMax: number;
  axes: RadarAxis[]; rings: { f: number; label: string }[];
  polys: { points: [number, number][] }[];
  at: (i: number, r: number) => [number, number];
};

/** A web that grows with the card (height 280-440, no fixed cap): each axis spoke ends at a corner and its name sits
 *  beyond the tip, anchored away from the centre. Values scale from zero to the next round number above the largest. */
export function radarLayout(spec: ChartSpec, W: number): RadarLayout {
  const axes = spec.x.map(String);
  const n = Math.max(axes.length, 1);
  const series = spec.series.slice(0, 3);
  const H = clamp(Math.round(W * 0.72), 280, 440);
  const pad = Math.min(120, widest(axes) + 12);
  const R = Math.max(60, Math.min(H / 2 - 28, W / 2 - pad));
  const cx = W / 2, cy = H / 2;
  const at = (i: number, r: number): [number, number] => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };
  const max = Math.max(1, ...series.flatMap((s) => numbers(s.data)));
  const niceMax = niceTicks(0, max, 4).at(-1)!;
  const spokes = axes.map((label, i): RadarAxis => {
    const [x, y] = at(i, R);
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    const c = Math.cos(a), s = Math.sin(a);
    const anchor = Math.abs(c) < 0.25 ? "middle" : c > 0 ? "start" : "end";
    const [ox, oy] = at(i, R + 10);
    return { i, label, x, y, lx: ox, ly: s < -0.5 ? oy - 4 : s > 0.5 ? oy + 12 : oy + 4, anchor };
  });
  const polys = series.map((s) => ({
    points: axes.map((_, i) => {
      const v = s.data[i];
      return at(i, R * clamp(typeof v === "number" ? v / niceMax : 0, 0, 1));
    }),
  }));
  return { W, H, cx, cy, R, n, top: cy - R, niceMax, axes: spokes, polys, at,
    rings: [0.25, 0.5, 0.75, 1].map((f) => ({ f, label: fmt(niceMax * f, unitOf(spec)) })) };
}

// --- pareto ----------------------------------------------------------------------------------------------

export type ParetoItem = { src: number; label: string; text: string; shown: boolean; v: number; cum: number; share: number;
  x: number; w: number; barTop: number; cumY: number; valueLabel: string };
export type ParetoLayout = {
  W: number; H: number; left: number; right: number; top: number; base: number; slot: number;
  ticks: number[]; cumTicks: number[]; yAt: (v: number) => number; cumAt: (c: number) => number; items: ParetoItem[];
};

/** Bars largest first on a count axis from zero (value written on each bar), the running share as a line on a 0-100%
 *  axis on the right. Categories with no positive value are not drawn. */
export function paretoLayout(spec: ChartSpec, W: number): ParetoLayout {
  const data = spec.series[0]?.data ?? [];
  const rows = spec.x.map((label, i) => ({ src: i, label: String(label), v: data[i] }))
    .filter((d): d is { src: number; label: string; v: number } => typeof d.v === "number" && d.v > 0)
    .sort((a, b) => b.v - a.v);
  const total = rows.reduce((s, d) => s + d.v, 0);
  const ticks = niceTicks(0, rows[0]?.v ?? 1, 4);
  const axisMax = ticks[ticks.length - 1];
  const unit = unitOf(spec);
  const left = Math.round(widest(ticks.map((t) => fmt(t, unit)))) + TICK_GAP + 6;
  const right = W - 44, top = 22, H = clamp(Math.round(280), 200, 480), base = H - 36;
  const n = Math.max(rows.length, 1);
  const slot = (right - left) / n;
  const yAt = (v: number) => base - (v / axisMax) * (base - top);
  const cumAt = (c: number) => base - c * (base - top);
  const longest = widest(rows.map((r) => r.label));
  const every = slot >= Math.min(longest, 96) ? 1 : Math.ceil(56 / slot);
  let running = 0;
  const items = rows.map((r, i): ParetoItem => {
    running += r.v;
    const cum = total > 0 ? running / total : 0;
    return { src: r.src, label: r.label, text: clip(r.label, Math.max(slot - 2, 36)), shown: i % every === 0, v: r.v, cum,
      share: total > 0 ? r.v / total : 0, x: left + slot * (i + 0.5), w: clamp(slot * 0.62, 8, 64),
      barTop: yAt(r.v), cumY: cumAt(cum), valueLabel: fmt(r.v, unit) };
  });
  return { W, H, left, right, top, base, slot, ticks, cumTicks: [0, 0.25, 0.5, 0.75, 1], yAt, cumAt, items };
}

// --- control ---------------------------------------------------------------------------------------------

export type ControlPoint = { i: number; v: number; x: number; y: number; out: "above" | "below" | null };
export type ControlLayout = {
  W: number; H: number; left: number; right: number; top: number; base: number;
  mean: number; sd: number; ucl: number; lcl: number; meanY: number; uclY: number; lclY: number;
  limitLabels: { text: string; y: number }[];
  ticks: number[]; yAt: (v: number) => number; xAt: (i: number) => number; xLabels: number[];
  points: ControlPoint[]; outside: number;
};

/** The SPC chart: readings in time order, the centre line and the 3-sigma limits (written at the right edge), x labels
 *  along the bottom, and each reading beyond a limit marked. */
export function controlLayout(spec: ChartSpec, W: number): ControlLayout {
  const data = spec.series[0]?.data ?? [];
  const values = numbers(data);
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const sd = values.length ? Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) : 0;
  const ucl = mean + 3 * sd, lcl = mean - 3 * sd;
  const unit = unitOf(spec);
  const ticks = niceTicks(Math.min(lcl, ...values), Math.max(ucl, ...values), 4);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const words = [`UCL ${fmt(ucl, unit)}`, `mean ${fmt(mean, unit)}`, `LCL ${fmt(lcl, unit)}`];
  const left = Math.round(widest(ticks.map((t) => fmt(t, unit)))) + TICK_GAP + 6;
  const right = W - Math.round(widest(words)) - 14;
  const top = 14, H = clamp(Math.round(260), 180, 480), base = H - 32;
  const n = spec.x.length;
  const yAt = (v: number) => base - ((v - lo) / (hi - lo || 1)) * (base - top);
  const xAt = (i: number) => (n <= 1 ? (left + right) / 2 : left + (i / (n - 1)) * (right - left));
  const points = data.flatMap((v, i): ControlPoint[] => (typeof v === "number" && isFinite(v)
    ? [{ i, v, x: xAt(i), y: yAt(v), out: sd > 0 && v > ucl ? "above" : sd > 0 && v < lcl ? "below" : null }] : []));
  const [uy, my, ly] = spreadLabels([yAt(ucl), yAt(mean), yAt(lcl)], 13);
  return { W, H, left, right, top, base, mean, sd, ucl, lcl, meanY: yAt(mean), uclY: yAt(ucl), lclY: yAt(lcl),
    limitLabels: [{ text: words[0], y: uy }, { text: words[1], y: my }, { text: words[2], y: ly }],
    ticks, yAt, xAt, points, outside: points.filter((p) => p.out).length,
    xLabels: xLabelsShown(n, n > 1 ? (right - left) / (n - 1) : 0, 56) };
}

// --- bubble ----------------------------------------------------------------------------------------------

export type BubbleDot = { i: number; x: number; y: number; size: number | null; cx: number; cy: number; r: number;
  name?: string; showName: boolean };
export type BubbleLayout = {
  W: number; H: number; left: number; right: number; top: number; base: number; rMax: number; numericX: boolean;
  dots: BubbleDot[]; xTicks: { text: string; x: number }[]; yTicks: { v: number; y: number; text: string }[];
};

/** A scatter with a third number as the bubble's size. The scale is padded inward by the largest radius, so no bubble
 *  crosses the axes or the card's edge. x is the dot's place when numeric (otherwise dots are spaced evenly and x
 *  names them); the names go beside the bubbles (all of them up to 12, else the biggest eight). */
export function bubbleLayout(spec: ChartSpec, W: number): BubbleLayout {
  const ys = spec.series[0]?.data ?? [];
  const sizes = spec.series[1]?.data ?? [];
  const numericX = spec.x.length > 0 && spec.x.every(isNumeric);
  const rows = spec.x.map((x, i) => ({ i, x: numericX ? Number(x) : i, y: ys[i], s: sizes[i] }))
    .filter((p): p is { i: number; x: number; y: number; s: number | null } => typeof p.y === "number" && isFinite(p.y));
  const unit = unitOf(spec);
  const yTicksAll = niceTicks(Math.min(...rows.map((d) => d.y), 0), Math.max(...rows.map((d) => d.y), 1), 4);
  const left = Math.round(widest(yTicksAll.map((t) => fmt(t, unit)))) + TICK_GAP + 8;
  const right = W - 10, top = 20, H = clamp(Math.round(W * 0.55), 260, 440), base = H - 34;
  const rMax = clamp(W * 0.05, 14, 28), rMin = 5;
  const sizeMax = Math.max(1, ...rows.map((d) => (typeof d.s === "number" ? d.s : 0)));
  const xLo = Math.min(...rows.map((d) => d.x)), xHi = Math.max(...rows.map((d) => d.x));
  const yLo = Math.min(...rows.map((d) => d.y)), yHi = Math.max(...rows.map((d) => d.y));
  const xAt = (v: number) => (xHi === xLo ? (left + right) / 2 : left + rMax + ((v - xLo) / (xHi - xLo)) * (right - left - 2 * rMax));
  const yAt = (v: number) => (yHi === yLo ? (top + base) / 2 : base - rMax - ((v - yLo) / (yHi - yLo)) * (base - top - 2 * rMax));
  const r = (s: number | null) => (typeof s === "number" && s > 0 ? rMin + Math.sqrt(s / sizeMax) * (rMax - rMin) : 6);
  const biggest = new Set(rows.slice().sort((a, b) => (b.s ?? 0) - (a.s ?? 0)).slice(0, 8).map((d) => d.i));
  const names = bubbleNames(spec);
  const dots = rows.map((d): BubbleDot => {
    const name = names[d.i];
    return { i: d.i, x: d.x, y: d.y, size: typeof d.s === "number" ? d.s : null, cx: xAt(d.x), cy: yAt(d.y), r: r(d.s ?? null),
      name, showName: !!name && (rows.length <= 12 || biggest.has(d.i)) };
  });
  const within = (ticks: number[], lo: number, hi: number) => {
    const inside = ticks.filter((t) => t >= lo && t <= hi);
    return inside.length >= 2 ? inside : [lo, hi];
  };
  const xTicks = numericX
    ? within(niceTicks(xLo, xHi, 4), xLo, xHi).map((v) => ({ text: fmt(v), x: xAt(v) }))
    : dots.filter((_, k, all) => k % Math.max(1, Math.ceil(64 / ((right - left) / Math.max(all.length, 1)))) === 0)
      .map((d) => ({ text: clip(String(spec.x[d.i]), 72), x: d.cx }));
  const yTicks = within(niceTicks(yLo, yHi, 4), yLo, yHi).map((v) => ({ v, y: yAt(v), text: fmt(v, unit) }));
  return { W, H, left, right, top, base, rMax, numericX, dots, xTicks, yTicks };
}

// --- box -------------------------------------------------------------------------------------------------

export type BoxGroup = { label: string; n: number; min: number; q1: number; med: number; q3: number; max: number; x: number; w: number };
export type BoxLayout = {
  W: number; H: number; left: number; right: number; top: number; base: number;
  ticks: number[]; yAt: (v: number) => number; groups: BoxGroup[];
};

/** The linear-interpolated quantile of sorted numbers: ([1,2,3,4], .5) → 2.5 */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const next = sorted[Math.min(base + 1, sorted.length - 1)];
  return sorted[base] + (next - sorted[base]) * (pos - base);
}

/** A box per group (median, quartiles, whiskers to the extremes) against a value scale on the left. */
export function boxLayout(spec: ChartSpec, W: number): BoxLayout {
  const stats = spec.series.map((s, k) => ({ label: String(spec.x[k] ?? s.name ?? `Group ${k + 1}`), v: numbers(s.data).sort((a, b) => a - b) }))
    .filter((g) => g.v.length);
  const all = stats.flatMap((g) => g.v);
  const unit = unitOf(spec);
  const ticks = niceTicks(Math.min(...all), Math.max(...all), 4);
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const left = Math.round(widest(ticks.map((t) => fmt(t, unit)))) + TICK_GAP + 6;
  const right = W - 10, top = 14, H = clamp(Math.round(280), 200, 480), base = H - 32;
  const slot = (right - left) / Math.max(stats.length, 1);
  const yAt = (v: number) => base - ((v - lo) / (hi - lo || 1)) * (base - top);
  const groups = stats.map((g, k): BoxGroup => ({ label: g.label, n: g.v.length, min: g.v[0], q1: quantile(g.v, 0.25),
    med: quantile(g.v, 0.5), q3: quantile(g.v, 0.75), max: g.v[g.v.length - 1], x: left + slot * (k + 0.5), w: clamp(slot * 0.5, 14, 72) }));
  return { W, H, left, right, top, base, ticks, yAt, groups };
}

// --- funnel ----------------------------------------------------------------------------------------------

export type FunnelRow = { src: number; label: string; text: string; v: number; conv: number | null; ofFirst: number | null;
  y: number; x: number; w: number; valueText: string; inside: boolean };
export type FunnelLayout = { W: number; H: number; rows: FunnelRow[]; labelW: number; convX: number; rowH: number; barH: number };

/** Stages in the order written, each bar centred in the track and as wide as its count; the step conversion (this
 *  stage as a share of the one before) is written at the right. A stage with no count is skipped. */
export function funnelLayout(spec: ChartSpec, W: number): FunnelLayout {
  const data = spec.series[0]?.data ?? [];
  const rows = spec.x.map((label, i) => ({ src: i, label: String(label), v: data[i] }))
    .filter((r): r is { src: number; label: string; v: number } => typeof r.v === "number" && r.v >= 0);
  const max = Math.max(1, ...rows.map((r) => r.v));
  const labelW = Math.round(clamp(widest(rows.map((r) => r.label)) + 4, 56, W * 0.3));
  const x0 = labelW + 12, x1 = W - 56, trackW = Math.max(x1 - x0, 40), centre = x0 + trackW / 2;
  const rowH = 38, barH = 26;
  const unit = unitOf(spec);
  return { W, H: rows.length * rowH + 8, labelW, convX: W - 4, rowH, barH,
    rows: rows.map((r, i) => {
      const prev = i > 0 ? rows[i - 1].v : r.v;
      const w = Math.max(4, (r.v / max) * trackW);
      const valueText = fmt(r.v, unit);
      return { src: r.src, label: r.label, text: clip(r.label, labelW), v: r.v, conv: i > 0 && prev > 0 ? Math.round((r.v / prev) * 100) : null,
        ofFirst: rows[0].v > 0 ? r.v / rows[0].v : null, y: 4 + i * rowH, x: centre - w / 2, w, valueText,
        inside: w >= textWidth(valueText, 12) + 14 };
    }) };
}

// --- bullet ----------------------------------------------------------------------------------------------

export type BulletRow = { i: number; label: string; text: string; y: number; x: number; barW: number; value: number | null;
  target: number | null; targetX: number | null; valueText: string; hit: boolean };
export type BulletLayout = { W: number; H: number; x0: number; x1: number; labelW: number; valueW: number; rowH: number;
  rows: BulletRow[]; bands: { from: number; to: number }[]; ticks: { text: string; x: number }[]; axisY: number };

/** One thin actual-vs-target strip per row on a SHARED scale (so rows compare), the value and its target written at
 *  the right and a scale along the bottom. Bands behind the track are drawn only when the board gave them. */
export function bulletLayout(spec: ChartSpec, W: number): BulletLayout {
  const actual = spec.series[0]?.data ?? [];
  const targets = spec.series[1]?.data ?? [];
  const bandEnds = spec.bands ?? [];
  const top = Math.max(1, ...numbers([...actual, ...targets]), ...bandEnds);
  const niceTop = niceTicks(0, top, 4);
  const axisMax = niceTop[niceTop.length - 1];
  const unit = unitOf(spec);
  const texts = spec.x.map((_, i) => {
    const v = actual[i], t = targets[i];
    return `${typeof v === "number" ? fmt(v, unit) : "–"}${typeof t === "number" ? ` / ${fmt(t, unit)}` : ""}`;
  });
  const labelW = Math.round(clamp(widest(spec.x.map(String)) + 4, 56, W * 0.3));
  const valueW = Math.round(widest(texts, 12)) + 8;
  const x0 = labelW + 12, x1 = Math.max(W - valueW - 12, x0 + 40);
  const at = (v: number) => x0 + (clamp(v, 0, axisMax) / axisMax) * (x1 - x0);
  const rowH = 36;
  const rows = spec.x.map((label, i): BulletRow => {
    const v = typeof actual[i] === "number" && isFinite(actual[i] as number) ? (actual[i] as number) : null;
    const t = typeof targets[i] === "number" && isFinite(targets[i] as number) ? (targets[i] as number) : null;
    return { i, label: String(label), text: clip(String(label), labelW), y: 4 + i * rowH, x: x0, barW: v === null ? 0 : at(v) - x0,
      value: v, target: t, targetX: t === null ? null : at(t), valueText: texts[i], hit: v !== null && t !== null && v >= t };
  });
  const bands = bandEnds.map((b, k) => ({ from: k === 0 ? 0 : bandEnds[k - 1], to: b })).filter((b) => b.to > b.from);
  const axisY = 4 + rows.length * rowH + 10;
  return { W, H: axisY + 10, x0, x1, labelW, valueW, rowH, rows,
    bands: bands.map((b) => ({ from: at(b.from), to: at(b.to) })),
    ticks: spacedTicks(niceTop.map((v) => ({ text: fmt(v, unit), x: at(v) }))), axisY };
}

/** The scale's values that fit along the bottom without touching: the first, then every k-th, so neighbours are at
 *  least as far apart as the widest value and 8px more (and the last when it lands on a kept step).
 *  "₹0 … ₹8,000" in 5 steps 62px apart, each about 40px wide → all 5;  the same 31px apart → ₹0, ₹4,000, ₹8,000 */
function spacedTicks(ticks: { text: string; x: number }[]): { text: string; x: number }[] {
  if (ticks.length < 2) return ticks;
  const step = ticks[1].x - ticks[0].x;
  const room = widest(ticks.map((t) => t.text)) + 8;
  const every = Math.max(1, Math.ceil(room / (step || 1)));
  return ticks.filter((_, k) => k % every === 0);
}

// --- treemap / heatmap -----------------------------------------------------------------------------------

export type Tile = { i: number; label: string; x: number; y: number; w: number; h: number; weight: number;
  change: number | null; changeText: string; weightText: string; share: number; fill: string; depth: number;
  showLabel: boolean; showSecond: boolean; text: string; second: string; tip: string };
export type TreemapLayout = { W: number; H: number; heat: boolean; tiles: Tile[]; maxAbs: number };

type Cut = { x: number; y: number; w: number; h: number };

/** Cut the field into rectangles with areas proportional to `sizes` (largest first), splitting where the running sum
 *  passes half and alternating along the longer side. */
function cut(sizes: number[], box: Cut, out: Cut[]): void {
  if (sizes.length === 1) { out.push(box); return; }
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  let acc = 0, split = 1;
  for (let i = 0; i < sizes.length - 1; i++) {
    acc += sizes[i];
    if (acc >= total / 2) { split = i + 1; break; }
  }
  const frac = sizes.slice(0, split).reduce((a, b) => a + b, 0) / total;
  const left = sizes.slice(0, split), right = sizes.slice(split);
  if (box.w >= box.h) {
    cut(left, { ...box, w: box.w * frac }, out);
    cut(right, { ...box, x: box.x + box.w * frac, w: box.w * (1 - frac) }, out);
  } else {
    cut(left, { ...box, h: box.h * frac }, out);
    cut(right, { ...box, y: box.y + box.h * frac, h: box.h * (1 - frac) }, out);
  }
}

/** Tiles sized by weight (or by the absolute move when no weight was given). With a `change` each tile is green when it
 *  went up and red when it went down, mixed deeper with the bigger move and into the page colour so text keeps its
 *  contrast on any theme; without one every tile is the theme accent in a strength that follows its size. A tile too
 *  small for its words drops them (and keeps a tooltip). */
export function treemapLayout(spec: ChartSpec, W: number): TreemapLayout {
  const weights = spec.series[0]?.data ?? [];
  const change = spec.change ?? null;
  const heat = change !== null;
  const items = spec.x.map((label, i) => ({ i, label: String(label), w: weights[i] ?? null }))
    .filter((d): d is { i: number; label: string; w: number } => typeof d.w === "number" && d.w > 0)
    .sort((a, b) => b.w - a.w);
  const H = clamp(Math.round(W * 0.56), 240, 420);
  const rects: Cut[] = [];
  if (items.length) cut(items.map((d) => d.w), { x: 0, y: 0, w: W, h: H }, rects);
  const total = items.reduce((s, d) => s + d.w, 0) || 1;
  const maxW = items[0]?.w ?? 1;
  const maxAbs = Math.max(0, ...numbers(change ?? []).map(Math.abs));
  const cUnit = spec.changeUnit ?? "%";
  const unit = unitOf(spec);
  const tiles = items.map((d, k): Tile => {
    const c = change ? change[d.i] ?? null : null;
    const r = rects[k];
    const x = r.x + 1, y = r.y + 1, w = Math.max(r.w - 2, 1), h = Math.max(r.h - 2, 1);
    const depth = heat ? (c === null || maxAbs === 0 ? 0 : Math.min(1, Math.abs(c) / maxAbs)) : d.w / maxW;
    const mix = (token: string, pct: number) => `color-mix(in srgb, var(${token}) ${Math.round(pct)}%, var(--t-surface-2))`;
    const fill = heat ? (c === null || c === 0 ? "var(--t-well)" : mix(c > 0 ? "--t-good" : "--t-bad", 16 + 54 * depth))
      : mix("--t-chart-1", 14 + 34 * depth);
    const changeText = c === null ? "" : signed(c, cUnit);
    const weightText = spec.sizeBy === "move" ? "" : fmt(d.w, unit);
    const second = heat ? changeText : weightText;
    const share = d.w / total;
    const showLabel = w >= 46 && h >= 24;
    const tip = [d.label, changeText, weightText ? `size ${weightText}` : "", `${Math.round(share * 1000) / 10}% of the whole`].filter(Boolean).join(" · ");
    return { i: d.i, label: d.label, x, y, w, h, weight: d.w, change: c, changeText, weightText, share, fill, depth,
      showLabel, showSecond: showLabel && !!second && h >= 42 && w >= 54, text: clip(d.label, w - 14, 12), second, tip };
  });
  return { W, H, heat, tiles, maxAbs };
}
