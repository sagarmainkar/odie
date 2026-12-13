// A waterfall (a bridge): one column per point, each step from the balance it starts at to the one it ends at, each
// total pinned from zero. A thin line carries the balance across to the next column. Steps take the gain or loss tone
// and their sign is written on them too, so the colour repeats the text rather than carrying it alone.
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { fmt, type ChartSpec, type WaterfallBar } from "./chartData";
import { barPath } from "./chartGeometry";
import { TICK_GAP } from "./chartLayout";
import { waterfallColour, waterfallLayout, waterfallTip, waterfallValue, type WaterfallLayout } from "./pointLayout";
import { useWidth } from "./useWidth";
import { clearsOnLeave, pickKeys } from "./chartPick";
import { ChartTip } from "./ChartTip";

export function WaterfallChart({ spec }: { spec: ChartSpec }) {
  const plot = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const width = useWidth(plot);
  const [hover, setHover] = useState<number | null>(null);
  const layout = useMemo(() => waterfallLayout(spec, width), [spec, width]);
  const tip = hover === null || !layout.bars[hover] ? null : waterfallTip(spec, hover, layout);
  const unit = spec.series[0]?.unit ?? spec.unit;
  const shown = shownBar(layout, hover);
  const bar = shown === null ? null : layout.bars[shown];

  /** Picks the column under the pointer (an unknown step has none). */
  function pickAt(e: PointerEvent) {
    const r = svg.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const x = ((e.clientX - r.left) / r.width) * layout.W;
    let best = -1;
    let near = layout.slot / 2;
    layout.bars.forEach((b, i) => {
      if (b === null) return;
      const away = Math.abs(layout.xAt(i) - x);
      if (away <= near) {
        best = i;
        near = away;
      }
    });
    if (best >= 0) setHover(best);
  }

  return (
    <figure className="chart surface rounded-card px-4 pt-4 pb-3 my-2">
      <figcaption className="text-small font-semibold text-muted truncate">{spec.title ?? spec.series[0]?.name ?? "Waterfall"}</figcaption>
      {spec.figure !== false && bar && shown !== null && (
        <div className="flex items-baseline gap-2 mt-0.5 min-w-0">
          <span className="text-display-lg leading-tight font-extrabold tracking-[-0.03em] tabular-nums">{fmt(bar.to, unit)}</span>
          <span className="text-caption text-muted truncate">{String(spec.x[shown])}</span>
        </div>
      )}
      <div ref={plot} className="relative mt-2">
        <svg ref={svg} width="100%" height={layout.H} viewBox={`0 0 ${layout.W} ${layout.H}`} className="chart-svg"
          role="img" aria-label={nameOf(spec, layout)} {...pickKeys(layout.bars.length, hover, setHover)}
          onPointerDown={pickAt} onPointerMove={(e) => (e.buttons || e.pointerType === "mouse") && pickAt(e)}
          onPointerLeave={(e) => clearsOnLeave(e.pointerType) && setHover(null)}>
          <Axis spec={spec} layout={layout} />
          <g aria-hidden="true">
            {layout.bars.map((b, i) => {
              const prev = i ? layout.bars[i - 1] : null;
              if (!b || !prev) return null;
              const y = layout.yAt(prev.to);
              return <line key={i} x1={layout.xAt(i - 1) + layout.bar / 2} x2={layout.xAt(i) - layout.bar / 2} y1={y} y2={y} className="chart-rule-strong" />;
            })}
          </g>
          {layout.bars.map((b, i) => (b === null ? null : (
            <path key={i} d={barPath(layout.xAt(i) - layout.bar / 2, layout.bar, layout.yAt(b.from), layout.yAt(b.to))}
              fill={waterfallColour(b)} opacity={hover === null || hover === i ? 1 : 0.55} className="chart-bar" />
          )))}
          {layout.valueLabels && layout.bars.map((b, i) => (b === null ? null : (
            <text key={i} x={layout.xAt(i)} y={valueY(layout, b)} textAnchor="middle" className="chart-value">{waterfallValue(b, unit)}</text>
          )))}
          <g aria-hidden="true">
            {layout.labels.map((label, i) => (
              <text key={i} x={layout.xAt(i)} y={layout.H - 7} textAnchor="middle" className="chart-axis">{label}</text>
            ))}
          </g>
        </svg>
        <ChartTip tip={tip} />
      </div>
      {spec.source && <div className="text-tiny text-dim text-right">{spec.source}</div>}
    </figure>
  );
}

/** The bar the big number reads: the picked one, else the last when it was drawn; null when the run stopped short. */
function shownBar(layout: WaterfallLayout, hover: number | null): number | null {
  if (hover !== null) return hover;
  const last = layout.bars.length - 1;
  if (layout.bars[last]) return last;
  return null;
}

/** Where a bar's value is written: above its top for a rise or a total, under its bottom end for a fall. */
function valueY(layout: WaterfallLayout, b: WaterfallBar): number {
  if (b.to >= b.from) return layout.yAt(b.to) - 6;
  return layout.yAt(b.to) + 14;
}

/** The round values up the side and the line at zero. */
function Axis({ spec, layout }: { spec: ChartSpec; layout: WaterfallLayout }) {
  return (
    <g aria-hidden="true">
      {layout.ticks.map((t) => (
        <g key={t}>
          <line x1={layout.left} x2={layout.right} y1={layout.yAt(t)} y2={layout.yAt(t)} className="chart-rule" />
          <text x={layout.left - TICK_GAP} y={layout.yAt(t) + 4} textAnchor="end" className="chart-tick">{fmt(t, spec.unit)}</text>
        </g>
      ))}
      <line x1={layout.left} x2={layout.right} y1={layout.yAt(0)} y2={layout.yAt(0)} className="chart-rule-strong" />
    </g>
  );
}

/** The drawing's accessible name: what it bridges and where the balance ends. */
function nameOf(spec: ChartSpec, layout: WaterfallLayout): string {
  const drawn = layout.bars.filter((b): b is WaterfallBar => b !== null);
  const title = spec.title ?? "Waterfall";
  if (!drawn.length) return `${title}: no point with a value`;
  const unit = spec.series[0]?.unit ?? spec.unit;
  return `${title}: ${drawn.length} of ${spec.x.length} bars, balance ${fmt(drawn[drawn.length - 1].to, unit)}`;
}
