// The shell the nine "stats" kinds share (gauge, bullet, funnel, pareto, radar, control, bubble, box, treemap;
// StatCharts.tsx), so each feeds the same hover card (ChartTip) and keyboard pick (pickKeys) as bar, line and pie. A
// kind only says how many things can be picked, which one is under a drawing point, and what to tell about each; the
// frame does the rest: one svg drawn at the width the card has on screen (1 unit = 1 px, no stretching), and the
// card around it (title, legend, note, source). Ported from the sister project's charts on 2026-12-13.
import type { ReactNode, RefObject } from "react";
import type { ChartSpec } from "./chartData";
import { ChartTip } from "./ChartTip";
import type { useStatFrame } from "./useStatFrame";

type Frame = Omit<ReturnType<typeof useStatFrame>, "m">;

/** The figure: title, the drawing (an svg at its true size), the hover card, an optional legend and note under it, and
 *  the source. */
export function StatFigure({ spec, fallback, frame, height, label, children, legend, note }: {
  spec: ChartSpec; fallback: string; frame: Frame; height: number; label: string;
  children: ReactNode; legend?: ReactNode; note?: ReactNode;
}) {
  const { plot, svgProps, width, tip } = frame;
  return (
    <figure className={`chart chart-stat surface rounded-card px-4 pt-4 pb-3 my-2`}>
      <figcaption className="text-small font-semibold text-muted truncate">{spec.title ?? spec.series[0]?.name ?? fallback}</figcaption>
      <div ref={plot as RefObject<HTMLDivElement>} className="relative mt-3">
        <svg {...(svgProps as object)} width="100%" height={height} viewBox={`0 0 ${width} ${height}`}
          className="chart-svg" role="img" aria-label={label}>
          {children}
        </svg>
        <ChartTip tip={tip} />
      </div>
      {legend}
      {note && <div className="text-caption leading-4 text-muted mt-1.5">{note}</div>}
      {spec.source && <div className="text-tiny text-dim text-right">{spec.source}</div>}
    </figure>
  );
}

