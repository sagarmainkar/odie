// The nine "stats" chart kinds, each a hand-drawn SVG in the frame they share (StatFrame.tsx), their layouts in
// statLayout.ts: gauge (one value on a half circle), bullet (actual against target per row), funnel (stages and their
// conversion), pareto (the vital few and the running share), radar (several measures on shared axes), control (a
// process with its mean and 3-sigma limits), bubble (a scatter with a size), box (median, quartiles and whiskers per
// group) and treemap (tiles by weight; coloured by move, a heatmap). Ported from the sister project's charts on
// 2026-12-13.
import { fmt, partColour, seriesName, type ChartSpec } from "./chartData";
import { textWidth } from "./chartGeometry";
import { TICK_GAP } from "./chartLayout";
import type { Tip } from "./ChartTip";
import { boxLayout, bubbleLayout, bulletLayout, controlLayout, funnelLayout, gaugeLayout, paretoLayout, radarLayout,
  treemapLayout } from "./statLayout";
import { StatFigure } from "./StatFrame";
import { dim, useStatFrame } from "./useStatFrame";

/** The colour a one-series stats chart draws in: the chart palette's first, as every other chart's first series. */
const ACCENT = partColour(0);
const ACCENT_SOFT = "color-mix(in srgb, var(--t-chart-1) 18%, transparent)";

// gauge: one value on a half-circle scale against an optional target, with the scale's low end on the left and its
// high end on the right. Bands (poor / fair / good) are drawn only when the board gives them, in theme tones.

export function Gauge({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const g = gaugeLayout(spec, W);
    const hit = g.value !== null && g.target !== undefined && g.value >= g.target;
    const tone = hit ? "var(--t-good)" : ACCENT;
    const where = (v: number): [number, number] => g.pt(g.t(v));
    const scale = `${fmt(g.min, spec.unit)} to ${fmt(g.max, spec.unit)}`;
    const gap = g.value !== null && g.target !== undefined
      ? (hit ? `${fmt(g.value - g.target, spec.unit)} past the target` : `${fmt(g.target - g.value, spec.unit)} short of the target`) : undefined;
    const tips: (Tip | null)[] = [];
    if (g.value !== null) {
      const [x, y] = where(g.value);
      tips.push({ x, y, title: spec.title ?? "Gauge", rows: [
        { colour: tone, name: "Value", value: fmt(g.value, spec.unit) },
        ...(g.target !== undefined ? [{ colour: "var(--t-ink)", name: "Target", value: fmt(g.target, spec.unit) }] : []),
        { colour: "var(--t-line-2)", name: "Scale", value: scale }], note: gap });
    }
    if (g.target !== undefined) {
      const [x, y] = where(g.target);
      tips.push({ x, y, title: "Target", rows: [{ colour: "var(--t-ink)", name: "Target", value: fmt(g.target, spec.unit) },
        ...(g.value !== null ? [{ colour: tone, name: "Value", value: fmt(g.value, spec.unit) }] : [])], note: gap });
    }
    const locate = (x: number, y: number) => {
      if (g.target !== undefined) {
        const [tx, ty] = where(g.target);
        if (Math.hypot(tx - x, ty - y) <= 14 && g.value !== null) return 1;
      }
      return g.value !== null && y <= g.cy + 16 && Math.hypot(x - g.cx, y - g.cy) <= g.R + g.sw / 2 + 6 ? 0 : null;
    };
    return { ...g, n: tips.length, locate, tip: (i: number) => tips[i] ?? null, tone };
  });
  const g = frame.m;
  const [targetA, targetB] = g.target === undefined ? [null, null] : [g.pt(g.t(g.target), g.R - g.sw / 2 - 3), g.pt(g.t(g.target), g.R + g.sw / 2 + 3)];
  return (
    <StatFigure spec={spec} fallback="Gauge" frame={frame} height={g.H} label={label(spec, g.value, g.min, g.max, g.target)}>
      <g aria-hidden="true">
        <path className="chart-gauge-track" d={g.arc(0, 1)} stroke="var(--t-line)" fill="none" strokeWidth={g.sw} strokeLinecap="round" />
        {g.bands.map((b, i) => (
          <path key={i} className="chart-gauge-band" d={g.arc(b.from, b.to)} stroke={b.tone} strokeOpacity={0.3} fill="none" strokeWidth={g.sw} />
        ))}
        {g.value !== null && g.t(g.value) > 0 && (
          <path className="chart-gauge-value" d={g.arc(0, g.t(g.value))} stroke={g.tone} fill="none" strokeWidth={g.sw}
            strokeLinecap="round" opacity={frame.hover === 0 || frame.hover === null ? 1 : 0.7} />
        )}
        {targetA && targetB && (
          <line className="chart-gauge-target" x1={targetA[0]} y1={targetA[1]} x2={targetB[0]} y2={targetB[1]} stroke="var(--t-ink)"
            strokeWidth={3} strokeLinecap="round" />
        )}
        <text className="chart-gauge-big" x={g.cx} y={g.cy - 4} textAnchor="middle" style={{ fontSize: g.bigSize }}>
          {g.value === null ? "–" : fmt(g.value, spec.unit)}
        </text>
        {g.target !== undefined && <text className="chart-gauge-sub" x={g.cx} y={g.cy + 14} textAnchor="middle">target {fmt(g.target, spec.unit)}</text>}
        <text className="chart-gauge-min chart-axis" x={g.minLabel.x} y={g.minLabel.y} textAnchor={g.minLabel.anchor}>{g.minLabel.text}</text>
        <text className="chart-gauge-max chart-axis" x={g.maxLabel.x} y={g.maxLabel.y} textAnchor={g.maxLabel.anchor}>{g.maxLabel.text}</text>
      </g>
    </StatFigure>
  );
}

function label(spec: ChartSpec, value: number | null, min: number, max: number, target?: number): string {
  const v = value === null ? "no value" : fmt(value, spec.unit);
  return `${spec.title || "Gauge"}: ${v} on a scale ${fmt(min, spec.unit)} to ${fmt(max, spec.unit)}${target !== undefined ? `, target ${fmt(target, spec.unit)}` : ""}`;
}

// bullet: a thin actual-vs-target strip per row on one shared scale (so rows compare), the value and its target
// written at the right. Qualitative bands behind the track are drawn only when the board gives them.

export function Bullet({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const b = bulletLayout(spec, W);
    const unit = spec.series[0]?.unit ?? spec.unit;
    return { ...b, n: b.rows.length, vertical: true,
      locate: (_x: number, y: number) => {
        const k = Math.floor((y - 4) / b.rowH);
        return k >= 0 && k < b.rows.length ? k : null;
      },
      tip: (i: number) => {
        const r = b.rows[i];
        if (!r) return null;
        const gap = r.value !== null && r.target !== null
          ? r.hit ? `${fmt(r.value - r.target, unit)} past the target` : `${fmt(r.target - r.value, unit)} short of the target` : undefined;
        return { x: r.x + Math.max(r.barW, 4), y: r.y + 4, title: r.label, note: gap, rows: [
          { colour: r.hit ? "var(--t-good)" : ACCENT, name: spec.series[0]?.name ?? "Actual", value: r.value === null ? "–" : fmt(r.value, unit) },
          ...(r.target !== null ? [{ colour: "var(--t-ink)", name: spec.series[1]?.name ?? "Target", value: fmt(r.target, unit) }] : [])] };
      } };
  });
  const b = frame.m;
  return (
    <StatFigure spec={spec} fallback="Bullet" frame={frame} height={b.H}
      label={`${spec.title ?? "Bullet"}: ${b.rows.map((r) => `${r.label} ${r.valueText}`).join(", ")}`}>
      <g aria-hidden="true">
        {b.ticks.map((t, k) => (
          <g key={k}>
            <line x1={t.x} x2={t.x} y1={4} y2={b.axisY - 8} className="chart-rule" />
            <text x={t.x} y={b.axisY + 6} textAnchor="middle" className="chart-tick">{t.text}</text>
          </g>
        ))}
        {b.rows.map((r, i) => (
          <g key={i} opacity={dim(frame.hover, i)}>
            <text className="chart-axis chart-bullet-label" x={0} y={r.y + 18}>{r.text}</text>
            <rect className="chart-bullet-track" x={b.x0} y={r.y + 6} width={b.x1 - b.x0} height={18} rx={3} fill="var(--t-well)" />
            {b.bands.map((band, k) => (
              <rect key={k} className="chart-bullet-band" x={band.from} y={r.y + 6} width={band.to - band.from} height={18}
                fill="var(--t-ink)" fillOpacity={0.05 + 0.05 * (k + 1)} />
            ))}
            {r.value !== null && <rect className="chart-bullet-value" x={b.x0} y={r.y + 11} width={Math.max(r.barW, 0)} height={8} rx={2}
              fill={r.hit ? "var(--t-good)" : ACCENT} />}
            {r.targetX !== null && <line className="chart-bullet-target" x1={r.targetX} x2={r.targetX} y1={r.y + 3} y2={r.y + 27} stroke="var(--t-ink)" strokeWidth={3} strokeLinecap="round" />}
            <text className="chart-value chart-bullet-num" x={b.W} y={r.y + 19} textAnchor="end">{r.valueText}</text>
          </g>
        ))}
      </g>
    </StatFigure>
  );
}

// funnel: ordered stages, each bar as wide as its count and centred, with each step's conversion at the right.

export function Funnel({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const f = funnelLayout(spec, W);
    const unit = spec.series[0]?.unit ?? spec.unit;
    return { ...f, n: f.rows.length, vertical: true,
      locate: (_x: number, y: number) => {
        const k = Math.floor((y - 4) / f.rowH);
        return k >= 0 && k < f.rows.length ? k : null;
      },
      tip: (i: number) => {
        const r = f.rows[i];
        if (!r) return null;
        const note = [r.conv === null ? "" : `${r.conv}% of the stage before`, r.ofFirst === null || i === 0 ? "" : `${Math.round(r.ofFirst * 1000) / 10}% of the first`]
          .filter(Boolean).join(" · ");
        return { x: r.x + r.w / 2, y: r.y, title: r.label, rows: [{ colour: ACCENT, name: spec.series[0]?.name ?? "Count", value: fmt(r.v, unit) }],
          note: note || undefined };
      } };
  });
  const f = frame.m;
  return (
    <StatFigure spec={spec} fallback="Funnel" frame={frame} height={f.H}
      label={`${spec.title ?? "Funnel"}: ${f.rows.map((r) => `${r.label} ${r.valueText}`).join(", ")}`}>
      <g aria-hidden="true">
        {f.rows.map((r, i) => (
          <g key={i} opacity={dim(frame.hover, i)}>
            <text className="chart-axis chart-funnel-label" x={0} y={r.y + f.barH / 2 + 4}>{r.text}</text>
            <rect className="chart-funnel-bar" x={r.x} y={r.y} width={r.w} height={f.barH} rx={4} fill={ACCENT}><title>{r.label}: {r.valueText}</title></rect>
            <text className={r.inside ? "chart-funnel-value chart-funnel-in" : "chart-funnel-value chart-funnel-out"} y={r.y + f.barH / 2 + 4.5}
              x={r.inside ? r.x + r.w / 2 : r.x + r.w + 6} textAnchor={r.inside ? "middle" : "start"}
              fill={r.inside ? "#fff" : "var(--t-ink)"}>{r.valueText}</text>
            <text className="chart-axis chart-funnel-conv" x={f.convX} y={r.y + f.barH / 2 + 4} textAnchor="end">{r.conv === null ? "" : `${r.conv}%`}</text>
          </g>
        ))}
      </g>
    </StatFigure>
  );
}

// pareto: the vital few. Bars largest first on a count axis (the value written on each bar), the running share as a
// line on a 0-100% axis at the right.

export function Pareto({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const p = paretoLayout(spec, W);
    const unit = spec.series[0]?.unit ?? spec.unit;
    return { ...p, n: p.items.length,
      locate: (x: number, y: number) => {
        if (y < p.top - 14 || y > p.H || x < p.left || x > p.right) return null;
        return Math.min(p.items.length - 1, Math.max(0, Math.floor((x - p.left) / p.slot)));
      },
      tip: (i: number) => {
        const d = p.items[i];
        return d ? { x: d.x, y: d.barTop, title: d.label, rows: [{ colour: ACCENT, name: spec.series[0]?.name ?? "Count", value: fmt(d.v, unit) }],
          note: `${Math.round(d.share * 100)}% of the total · ${Math.round(d.cum * 100)}% cumulative` } : null;
      } };
  });
  const p = frame.m;
  const line = p.items.map((d) => `${d.x},${d.cumY}`).join(" ");
  return (
    <StatFigure spec={spec} fallback="Pareto" frame={frame} height={p.H}
      label={`${spec.title ?? "Pareto"}: ${p.items.map((d) => `${d.label} ${d.valueLabel}`).join(", ")}; the first ${p.items.length ? p.items.findIndex((d) => d.cum >= 0.8) + 1 : 0} make 80%`}>
      <g aria-hidden="true">
        {p.ticks.map((t) => (
          <g key={t}>
            <line x1={p.left} x2={p.right} y1={p.yAt(t)} y2={p.yAt(t)} className="chart-rule" />
            <text x={p.left - TICK_GAP} y={p.yAt(t) + 4} textAnchor="end" className="chart-tick">{fmt(t, spec.unit)}</text>
          </g>
        ))}
        {p.cumTicks.map((c) => (
          <text key={c} x={p.right + TICK_GAP} y={p.cumAt(c) + 4} className="chart-tick">{`${Math.round(c * 100)}%`}</text>
        ))}
        {p.items.map((d, i) => (
          <g key={i} opacity={dim(frame.hover, i)}>
            <rect className="chart-pareto-bar" x={d.x - d.w / 2} y={d.barTop} width={d.w} height={Math.max(p.base - d.barTop, 0)} rx={3} fill={ACCENT}>
              <title>{`${d.label}: ${d.valueLabel} · ${Math.round(d.cum * 100)}% cumulative`}</title>
            </rect>
            <text className="chart-value" x={d.x} y={d.barTop - 5} textAnchor="middle">{d.valueLabel}</text>
            {d.shown && <text className="chart-axis" x={d.x} y={p.base + 17} textAnchor="middle">{d.text}</text>}
          </g>
        ))}
        <polyline className="chart-pareto-cum" points={line} fill="none" stroke="var(--t-ink-2)" strokeWidth={2} strokeLinejoin="round" />
        {p.items.map((d, i) => <circle key={i} className="chart-pareto-dot" cx={d.x} cy={d.cumY} r={3.5} fill="var(--t-surface-2)" stroke="var(--t-ink-2)" strokeWidth={2} />)}
      </g>
    </StatFigure>
  );
}

// radar: several measures for one to three items on shared axes. The web grows with the card; each axis name sits at
// the corner it belongs to; the rings carry the scale.

/** A radar series' colour: its place in the chart palette, as every other chart's series. */
const tone = (k: number) => partColour(k);

export function Radar({ spec }: { spec: ChartSpec }) {
  const series = spec.series.slice(0, 3);
  const frame = useStatFrame(spec, (W) => {
    const r = radarLayout(spec, W);
    return { ...r, n: r.axes.length,
      locate: (x: number, y: number) => {
        if (Math.hypot(x - r.cx, y - r.cy) > r.R + 90) return null;
        let best = 0, near = Infinity;
        r.axes.forEach((a, i) => {
          let d = Math.abs(Math.atan2(y - r.cy, x - r.cx) - Math.atan2(a.y - r.cy, a.x - r.cx));
          if (d > Math.PI) d = 2 * Math.PI - d;
          if (d < near) [best, near] = [i, d];
        });
        return best;
      },
      tip: (i: number) => {
        const a = r.axes[i];
        if (!a) return null;
        const reach = Math.max(...series.map((s) => (typeof s.data[i] === "number" ? (s.data[i] as number) : 0)), 0);
        const [x, y] = r.at(i, r.R * Math.min(1, reach / r.niceMax));
        return { x, y, title: a.label,
          rows: series.map((s, k) => ({ colour: tone(k), name: seriesName(series, k),
            value: typeof s.data[i] === "number" ? fmt(s.data[i] as number, s.unit ?? spec.unit) : "–" })) };
      } };
  });
  const r = frame.m;
  return (
    <StatFigure spec={spec} fallback="Radar" frame={frame} height={r.H}
      label={`${spec.title ?? "Radar"} across ${spec.x.join(", ")}`}
      legend={series.length > 1 ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-caption leading-4 text-muted">
          {series.map((_, k) => <span key={k} className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: tone(k) }} />{seriesName(series, k)}</span>)}
        </div>) : undefined}>
      <g aria-hidden="true">
        {r.rings.map((g) => (
          <polygon key={g.f} fill="none" className="chart-rule" strokeWidth={1}
            points={r.axes.map((_, i) => r.at(i, r.R * g.f).join(",")).join(" ")} />
        ))}
        {r.axes.map((a) => <line key={a.i} x1={r.cx} y1={r.cy} x2={a.x} y2={a.y} className="chart-rule" strokeWidth={1} />)}
        {r.rings.map((g) => (
          <text key={g.f} x={r.cx + 4} y={r.cy - r.R * g.f - 3} className="chart-tick chart-halo">{g.label}</text>
        ))}
        {r.polys.map((poly, k) => (
          <g key={k}>
            <polygon className="chart-radar-area" points={poly.points.map((p) => p.join(",")).join(" ")} fill={tone(k)} fillOpacity={0.18}
              stroke={tone(k)} strokeWidth={2} strokeLinejoin="round" />
            {poly.points.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={3.5} fill={tone(k)} stroke="var(--t-surface-2)" strokeWidth={1.5} opacity={frame.hover === null || frame.hover === i ? 1 : 0.55} />)}
          </g>
        ))}
        {r.axes.map((a) => (
          <text key={a.i} className="chart-radar-name chart-axis" x={a.lx} y={a.ly} textAnchor={a.anchor}
            style={frame.hover === a.i ? { fill: "var(--t-ink)", fontWeight: 600 } : undefined}>{a.label}</text>
        ))}
      </g>
    </StatFigure>
  );
}

// control: a process measure in time order with its centre line and 3-sigma limits — ordinary variation against a
// change worth investigating. Limits are written at the right, x labels along the bottom, and a reading outside a
// limit is marked (a bigger red ring, not colour alone).

export function Control({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const c = controlLayout(spec, W);
    const unit = spec.series[0]?.unit ?? spec.unit;
    return { ...c, n: c.points.length,
      locate: (x: number, y: number) => {
        if (y < c.top - 10 || y > c.H) return null;
        let best = -1, near = Infinity;
        c.points.forEach((p, k) => { const d = Math.abs(p.x - x); if (d < near) [best, near] = [k, d]; });
        return best < 0 ? null : best;
      },
      tip: (k: number) => {
        const p = c.points[k];
        if (!p) return null;
        return { x: p.x, y: p.y, title: String(spec.x[p.i]), rows: [
          { colour: p.out ? "var(--t-bad)" : ACCENT, name: spec.series[0]?.name ?? "Reading", value: fmt(p.v, unit) }],
          note: p.out ? `${p.out === "above" ? "above the upper" : "below the lower"} limit (${fmt(p.out === "above" ? c.ucl : c.lcl, unit)})`
            : `within the limits (mean ${fmt(c.mean, unit)})` };
      } };
  });
  const c = frame.m;
  const last = spec.x.length - 1;
  const anchor = (i: number) => (i === 0 && last > 0 ? "start" : i === last && last > 0 ? "end" : "middle");
  return (
    <StatFigure spec={spec} fallback="Control chart" frame={frame} height={c.H}
      label={`${spec.title ?? "Control chart"}: mean ${fmt(c.mean, spec.unit)}, ${c.outside} point${c.outside === 1 ? "" : "s"} outside the limits`}
      note={<>mean {fmt(c.mean, spec.unit)} · UCL {fmt(c.ucl, spec.unit)} · LCL {fmt(c.lcl, spec.unit)}{c.outside > 0 ? ` · ${c.outside} outside` : ""}</>}>
      <g aria-hidden="true">
        {c.ticks.map((t) => (
          <g key={t}>
            <line x1={c.left} x2={c.right} y1={c.yAt(t)} y2={c.yAt(t)} className="chart-rule" />
            <text x={c.left - TICK_GAP} y={c.yAt(t) + 4} textAnchor="end" className="chart-tick">{fmt(t, spec.unit)}</text>
          </g>
        ))}
        <line className="chart-control-limit" x1={c.left} x2={c.right} y1={c.uclY} y2={c.uclY} stroke="var(--t-warn)" strokeDasharray="5 4" strokeWidth={1.5} />
        <line className="chart-control-limit" x1={c.left} x2={c.right} y1={c.lclY} y2={c.lclY} stroke="var(--t-warn)" strokeDasharray="5 4" strokeWidth={1.5} />
        <line className="chart-control-mean" x1={c.left} x2={c.right} y1={c.meanY} y2={c.meanY} stroke="var(--t-ink-2)" strokeWidth={1.5} />
        {c.limitLabels.map((l) => <text key={l.text} x={c.right + 8} y={l.y + 4} className="chart-tick">{l.text}</text>)}
        <polyline className="chart-control-line" points={c.points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={ACCENT} strokeWidth={2} strokeLinejoin="round" />
        {c.points.map((p, k) => (p.out ? (
          <g key={p.i} opacity={dim(frame.hover, k)}>
            <circle className="chart-control-ring" cx={p.x} cy={p.y} r={10} fill="none" stroke="var(--t-bad)" strokeWidth={2} />
            <circle className="chart-control-out" cx={p.x} cy={p.y} r={5.5} fill="var(--t-bad)" stroke="var(--t-surface-2)" strokeWidth={1.5} />
          </g>
        ) : (
          <circle key={p.i} className="chart-control-dot" cx={p.x} cy={p.y} r={frame.hover === k ? 5.5 : 3.5} fill={ACCENT} stroke="var(--t-surface-2)" strokeWidth={1.5} />
        )))}
        {c.xLabels.map((i) => <text key={i} x={c.xAt(i)} y={c.base + 19} textAnchor={anchor(i)} className="chart-axis">{String(spec.x[i])}</text>)}
      </g>
    </StatFigure>
  );
}

// bubble: a scatter with a third number as the bubble's size. Both axes are drawn, the bubbles are named, and the scale
// is padded inward by the largest radius so none crosses an edge. series[0] is y, series[1] (optional) the size.

export function Bubble({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const b = bubbleLayout(spec, W);
    const yUnit = spec.series[0]?.unit ?? spec.unit;
    return { ...b, n: b.dots.length,
      locate: (x: number, y: number) => {
        // Under the pointer: the topmost bubble wins (drawn big-to-small, so the smallest one covering the point; a
        // tie goes to the later one). Otherwise the nearest edge within reach.
        let best = -1, bestR = Infinity, reach = Infinity;
        b.dots.forEach((d, k) => {
          const away = Math.hypot(d.cx - x, d.cy - y) - d.r;
          if (away <= 0) { if (d.r <= bestR) [best, bestR, reach] = [k, d.r, -Infinity]; }
          else if (away <= 10 && reach !== -Infinity && away < reach) [best, reach] = [k, away];
        });
        return best < 0 ? null : best;
      },
      tip: (k: number) => {
        const d = b.dots[k];
        if (!d) return null;
        return { x: d.cx, y: d.cy - d.r, title: d.name ?? `Point ${d.i + 1}`, rows: [
          ...(b.numericX ? [{ colour: "var(--t-line-2)", name: spec.xLabel ?? "x", value: fmt(d.x) }] : []),
          { colour: ACCENT, name: seriesName(spec.series, 0), value: fmt(d.y, yUnit) },
          ...(d.size !== null ? [{ colour: ACCENT, name: spec.series[1] ? seriesName(spec.series, 1) : "Size", value: fmt(d.size, spec.series[1]?.unit) }] : [])] };
      } };
  });
  const b = frame.m;
  const yUnit = spec.series[0]?.unit ?? spec.unit;
  const order = b.dots.map((_, k) => k).sort((p, q) => b.dots[q].r - b.dots[p].r || p - q);   // big first, so small ones sit on top
  const yName = spec.yLabel ?? spec.series[0]?.name;
  return (
    <StatFigure spec={spec} fallback="Bubble" frame={frame} height={b.H}
      label={`${spec.title ?? "Bubble"}: ${b.dots.length} points${spec.series[1] ? `, bubble size is ${seriesName(spec.series, 1)}` : ""}`}
      note={spec.series[1] ? <>Bubble size = {seriesName(spec.series, 1)}</> : undefined}>
      <g aria-hidden="true">
        {b.yTicks.map((t) => (
          <g key={t.v}>
            <line x1={b.left} x2={b.right} y1={t.y} y2={t.y} className="chart-rule" />
            <text x={b.left - TICK_GAP} y={t.y + 4} textAnchor="end" className="chart-tick">{t.text}</text>
          </g>
        ))}
        <line x1={b.left} x2={b.right} y1={b.base} y2={b.base} className="chart-rule-strong" />
        {b.xTicks.map((t, k) => <text key={k} x={t.x} y={b.base + 17} textAnchor="middle" className="chart-axis">{t.text}</text>)}
        {yName && <text x={b.left} y={b.top - 8} className="chart-axis">{yName}</text>}
        {spec.xLabel && <text x={b.right} y={b.H - 2} textAnchor="end" className="chart-axis">{spec.xLabel}</text>}
        {order.map((k) => { const d = b.dots[k]; return (
          <circle key={d.i} className="chart-bubble-dot" cx={d.cx} cy={d.cy} r={d.r} fill={ACCENT} fillOpacity={0.35}
            stroke={ACCENT} strokeWidth={2} opacity={dim(frame.hover, k)}>
            <title>{`${d.name ?? `Point ${d.i + 1}`}: ${fmt(d.y, yUnit)}${d.size !== null ? ` · size ${fmt(d.size)}` : ""}`}</title>
          </circle>
        ); })}
        {b.dots.map((d) => {
          if (!d.showName || !d.name) return null;
          const fitsRight = d.cx + d.r + 4 + textWidth(d.name) <= b.W;
          return <text key={d.i} className="chart-bubble-name chart-axis chart-halo" x={fitsRight ? d.cx + d.r + 4 : d.cx - d.r - 4}
            y={d.cy + 4} textAnchor={fitsRight ? "start" : "end"}>{d.name}</text>;
        })}
      </g>
    </StatFigure>
  );
}

// box plot: median, quartiles and whiskers per group, from each series' raw values (one series per group), against
// a value scale on the left.

export function Box({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const b = boxLayout(spec, W);
    const unit = spec.series[0]?.unit ?? spec.unit;
    const slot = (b.right - b.left) / Math.max(b.groups.length, 1);
    return { ...b, n: b.groups.length,
      locate: (x: number, y: number) => (y < b.top - 8 || y > b.H || x < b.left || x > b.right ? null
        : Math.min(b.groups.length - 1, Math.max(0, Math.floor((x - b.left) / slot)))),
      tip: (i: number) => {
        const g = b.groups[i];
        return g ? { x: g.x, y: b.yAt(g.max), title: g.label, note: `${g.n} value${g.n === 1 ? "" : "s"}`, rows: [
          { colour: "var(--t-line-2)", name: "Max", value: fmt(g.max, unit) },
          { colour: ACCENT, name: "Upper quartile", value: fmt(g.q3, unit) },
          { colour: ACCENT, name: "Median", value: fmt(g.med, unit) },
          { colour: ACCENT, name: "Lower quartile", value: fmt(g.q1, unit) },
          { colour: "var(--t-line-2)", name: "Min", value: fmt(g.min, unit) }] } : null;
      } };
  });
  const b = frame.m;
  if (!b.groups.length) return null;
  const meds = b.groups.map((g) => g.med).sort((x, y) => x - y);
  return (
    <StatFigure spec={spec} fallback="Box plot" frame={frame} height={b.H}
      label={`${spec.title ?? "Box plot"} across ${b.groups.length} group${b.groups.length === 1 ? "" : "s"}: ${b.groups.map((g) => `${g.label} median ${fmt(g.med, spec.unit)}`).join(", ")}`}
      note={b.groups.length > 1 ? <>middle line = median · box = middle half · whiskers = lowest and highest (median of medians {fmt((meds[Math.floor((meds.length - 1) / 2)] + meds[Math.ceil((meds.length - 1) / 2)]) / 2, spec.unit)})</>
        : <>middle line = median · box = middle half · whiskers = lowest and highest</>}>
      <g aria-hidden="true">
        {b.ticks.map((t) => (
          <g key={t}>
            <line x1={b.left} x2={b.right} y1={b.yAt(t)} y2={b.yAt(t)} className="chart-rule" />
            <text x={b.left - TICK_GAP} y={b.yAt(t) + 4} textAnchor="end" className="chart-tick">{fmt(t, spec.unit)}</text>
          </g>
        ))}
        {b.groups.map((g, i) => (
          <g key={i} opacity={dim(frame.hover, i)}>
            <line className="chart-box-whisker" x1={g.x} x2={g.x} y1={b.yAt(g.min)} y2={b.yAt(g.max)} stroke="var(--t-ink-2)" strokeWidth={1.5} />
            <line x1={g.x - g.w * 0.25} x2={g.x + g.w * 0.25} y1={b.yAt(g.max)} y2={b.yAt(g.max)} stroke="var(--t-ink-2)" strokeWidth={1.5} />
            <line x1={g.x - g.w * 0.25} x2={g.x + g.w * 0.25} y1={b.yAt(g.min)} y2={b.yAt(g.min)} stroke="var(--t-ink-2)" strokeWidth={1.5} />
            <rect className="chart-box-box" x={g.x - g.w / 2} y={b.yAt(g.q3)} width={g.w} height={Math.max(2, b.yAt(g.q1) - b.yAt(g.q3))} rx={3}
              fill={ACCENT_SOFT} stroke={ACCENT} strokeWidth={2} />
            <line className="chart-box-median" x1={g.x - g.w / 2} x2={g.x + g.w / 2} y1={b.yAt(g.med)} y2={b.yAt(g.med)} stroke={ACCENT} strokeWidth={3} strokeLinecap="round" />
            <text className="chart-value chart-halo" x={g.x + g.w / 2 + 5} y={b.yAt(g.med) + 4}>{fmt(g.med, spec.unit)}</text>
            <text className="chart-axis" x={g.x} y={b.base + 19} textAnchor="middle">{g.label}</text>
          </g>
        ))}
      </g>
    </StatFigure>
  );
}

// treemap, and a heatmap when the board gives each part a signed change: tile size from the weight (or the absolute
// move), colour green for up and red for down, deeper for the bigger move, the sign kept in every label. A tile too
// small for its words keeps a tooltip (the hover card, and a native title), so nothing is unreadable.

export function Treemap({ spec }: { spec: ChartSpec }) {
  const frame = useStatFrame(spec, (W) => {
    const t = treemapLayout(spec, W);
    return { ...t, n: t.tiles.length,
      locate: (x: number, y: number) => {
        const k = t.tiles.findIndex((tile) => x >= tile.x - 1 && x <= tile.x + tile.w + 1 && y >= tile.y - 1 && y <= tile.y + tile.h + 1);
        return k < 0 ? null : k;
      },
      tip: (k: number) => {
        const tile = t.tiles[k];
        if (!tile) return null;
        return { x: tile.x + tile.w / 2, y: tile.y + 6, title: tile.label, rows: [
          ...(t.heat && tile.changeText ? [{ colour: tile.change !== null && tile.change < 0 ? "var(--t-bad)" : "var(--t-good)", name: "Change", value: tile.changeText }] : []),
          ...(tile.weightText ? [{ colour: ACCENT, name: spec.series[0]?.name ?? "Size", value: tile.weightText }] : []),
          { colour: "var(--t-line-2)", name: "Share", value: `${Math.round(tile.share * 1000) / 10}%` }],
          note: tile.showLabel ? undefined : "Too small to label on the map" };
      } };
  });
  const t = frame.m;
  if (!t.tiles.length) return null;
  return (
    <StatFigure spec={spec} fallback={t.heat ? "Heatmap" : "Treemap"} frame={frame} height={t.H}
      label={`${spec.title ?? (t.heat ? "Heatmap" : "Treemap")}: ${t.tiles.length} parts${t.heat ? ", coloured by change" : ""}`}
      legend={t.heat ? (
        <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-caption leading-4 text-muted">
          <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: "var(--t-good)" }} />Up</span>
          <span className="inline-flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: "var(--t-bad)" }} />Down</span>
        </div>) : undefined}
      note={t.heat ? <>{spec.sizeBy === "move" ? "Tile size = size of the move" : "Tile size = weight"} · deeper colour = bigger move</> : undefined}>
      <g>
        {t.tiles.map((tile, k) => (
          <g key={tile.i} opacity={dim(frame.hover, k)}>
            <rect className="chart-treemap-tile" x={tile.x} y={tile.y} width={tile.w} height={tile.h} rx={3} fill={tile.fill}
              stroke={frame.hover === k ? "var(--t-ink)" : "none"} strokeWidth={2}><title>{tile.tip}</title></rect>
            {tile.showLabel && <text className="chart-treemap-label" x={tile.x + 7} y={tile.y + 17}>{tile.text}</text>}
            {tile.showSecond && <text className="chart-treemap-value" x={tile.x + 7} y={tile.y + 33}>{tile.second}</text>}
          </g>
        ))}
      </g>
    </StatFigure>
  );
}
