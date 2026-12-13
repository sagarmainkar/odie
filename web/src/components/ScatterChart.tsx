// A scatter: one dot per point on two numeric scales, a colour per group. The x labels are numbers, not names, so the
// drawing carries round values along the bottom as well as up the side, and the title names the two axes ("Price
// against mileage"). Points are read left to right, then top to bottom, which is the order the arrow keys walk.
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { axisNames, chartScales, fmt, partColour, type ChartSpec } from "./chartData";
import { TICK_GAP } from "./chartLayout";
import { scatterLayout, scatterTip, type ScatterLayout } from "./pointLayout";
import { useWidth } from "./useWidth";
import { clearsOnLeave, pickKeys } from "./chartPick";
import { ChartTip } from "./ChartTip";
import { ChartLegend } from "./ChartLegend";

/** How near the pointer has to be to a dot to pick it, in drawing px. */
const PICK_RADIUS = 28;

export function ScatterChart({ spec }: { spec: ChartSpec }) {
  const plot = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const width = useWidth(plot);
  const [hover, setHover] = useState<number | null>(null);
  const scales = useMemo(() => chartScales(spec, null), [spec]);
  const layout = useMemo(() => scatterLayout(spec, width, scales), [spec, width, scales]);
  const tip = hover === null || !layout.dots[hover] ? null : scatterTip(spec, hover, layout);

  /** Picks the dot nearest the pointer, if one is within PICK_RADIUS; otherwise keeps the pick as it was. */
  function pickAt(e: PointerEvent) {
    const r = svg.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    const x = ((e.clientX - r.left) / r.width) * layout.W;
    const y = ((e.clientY - r.top) / r.height) * layout.H;
    let best = -1;
    let near = PICK_RADIUS;
    layout.dots.forEach((dot, i) => {
      const away = Math.hypot(dot.cx - x, dot.cy - y);
      if (away <= near) {
        best = i;
        near = away;
      }
    });
    if (best >= 0) setHover(best);
  }

  return (
    <figure className="chart surface rounded-card px-4 pt-4 pb-3 my-2">
      <figcaption className="text-small font-semibold text-muted truncate">{spec.title ?? spec.series[0]?.name ?? "Scatter"}</figcaption>
      <div ref={plot} className="relative mt-3">
        <svg ref={svg} width="100%" height={layout.H} viewBox={`0 0 ${layout.W} ${layout.H}`} className="chart-svg"
          role="img" aria-label={nameOf(spec, layout)} {...pickKeys(layout.dots.length, hover, setHover)}
          onPointerDown={pickAt} onPointerMove={(e) => (e.buttons || e.pointerType === "mouse") && pickAt(e)}
          onPointerLeave={(e) => clearsOnLeave(e.pointerType) && setHover(null)}>
          <Axis spec={spec} layout={layout} />
          {layout.dots.map((dot, i) => (
            <circle key={`${dot.series}-${i}`} cx={dot.cx} cy={dot.cy} r={hover === i ? 5.5 : 4.5} fill={partColour(dot.series)}
              opacity={hover === null || hover === i ? 1 : 0.55} className="chart-dot" />
          ))}
        </svg>
        <ChartTip tip={tip} />
      </div>
      {spec.series.length > 1 && <ChartLegend series={spec.series} />}
      {spec.source && <div className="text-tiny text-dim text-right">{spec.source}</div>}
    </figure>
  );
}

/** The scatter's scales: faint lines with round values up the side, and the round values along the bottom. */
function Axis({ spec, layout }: { spec: ChartSpec; layout: ScatterLayout }) {
  const names = axisNames(spec.title);
  return (
    <g aria-hidden="true">
      {layout.yTicks.map((t) => (
        <g key={t}>
          <line x1={layout.left} x2={layout.right} y1={layout.yAt(t)} y2={layout.yAt(t)} className="chart-rule" />
          <text x={layout.left - TICK_GAP} y={layout.yAt(t) + 4} textAnchor="end" className="chart-tick">{fmt(t, spec.unit)}</text>
        </g>
      ))}
      {layout.xTicks.map((t) => (
        <text key={t} x={layout.xAt(t)} y={layout.H - 10} textAnchor="middle" className="chart-axis">{fmt(t)}</text>
      ))}
      {names.x && <text x={layout.right} y={layout.H} textAnchor="end" className="chart-axis">{names.x}</text>}
    </g>
  );
}

/**
 * The drawing's accessible name: what it plots and how far the numbers run.
 *   "Price against mileage: mileage 9 to 62, price 1.2 to 24.6, 4 points"
 */
function nameOf(spec: ChartSpec, layout: ScatterLayout): string {
  const title = spec.title ?? "Scatter";
  const dots = layout.dots;
  const names = axisNames(spec.title);
  const spread = (values: number[]) => {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    if (lo === hi) return fmt(lo);
    return `${fmt(lo)} to ${fmt(hi)}`;
  };
  const count = `${dots.length} point${dots.length === 1 ? "" : "s"}`;
  return `${title}: ${names.x ?? "x"} ${spread(dots.map((d) => d.x))}, ${names.y ?? "y"} ${spread(dots.map((d) => d.y))}, ${count}`;
}
