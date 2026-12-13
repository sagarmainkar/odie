// The state the nine "stats" chart kinds share (StatCharts.tsx draws them in StatFrame.tsx's figure): the measured
// width, the kind's layout for it, the picked mark and its hover card, and the props that make the svg steerable by
// pointer and keyboard.
import { useMemo, useRef, useState, type PointerEvent } from "react";
import type { ChartSpec } from "./chartData";
import { clearsOnLeave, pickKeys } from "./chartPick";
import type { Tip } from "./ChartTip";
import { useWidth } from "./useWidth";

/** What a kind tells the frame. All coordinates are drawing units (= px). */
export type StatPick = {
  /** the drawing's height */
  H: number;
  /** how many things can be picked, in the order the arrow keys walk them */
  n: number;
  /** the thing under a drawing point, or null */
  locate: (x: number, y: number) => number | null;
  /** the hover card for thing i */
  tip: (i: number) => Tip | null;
  /** arrow keys step up and down as well (rows read top to bottom) */
  vertical?: boolean;
};

/** The frame's state for one drawing: `build` makes the kind's layout (plus what to pick in it) for the measured
 *  width; the frame hands it back as `m`, with the props that make the svg steerable. */
export function useStatFrame<M extends StatPick>(spec: ChartSpec, build: (width: number) => M) {
  const plot = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const width = useWidth(plot);
  const [hover, setHover] = useState<number | null>(null);
  const m = useMemo(() => build(width), [spec, width]);  // eslint-disable-line react-hooks/exhaustive-deps

  /** The thing under the pointer, in drawing units; null off every mark or before the drawing is laid out. */
  const at = (e: PointerEvent): number | null => {
    const r = svg.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return null;
    return m.locate(((e.clientX - r.left) / r.width) * width, ((e.clientY - r.top) / r.height) * m.H);
  };
  const tip = hover === null ? null : m.tip(hover);
  const svgProps = {
    ref: svg,
    ...pickKeys(m.n, hover, setHover, m.vertical ?? false),
    onPointerDown: (e: PointerEvent) => setHover(at(e)),
    onPointerMove: (e: PointerEvent) => {
      if (e.buttons || e.pointerType === "mouse") setHover(at(e));
    },
    onPointerLeave: (e: PointerEvent) => {
      if (clearsOnLeave(e.pointerType)) setHover(null);
    },
  };
  return { plot, width, hover, tip, svgProps, m };
}

/** How strongly mark i shows while another is picked: the picked one (or all, with none picked) fully, the rest faded.
 *  (null, 2) → 1;  (2, 2) → 1;  (1, 2) → 0.55 */
export function dim(hover: number | null, i: number): number {
  if (hover === null || hover === i) return 1;
  return 0.55;
}
