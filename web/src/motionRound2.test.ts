import { describe, expect, it } from "vitest";
import { chartArrivalClass, flipFrom, foldsShut, tabComesFrom, wantsLessMotion } from "./motion";
import { stepsLine, workedFor } from "./steps";
import { drawsInInk } from "./components/chartData";
import type { ChartSpec } from "./components/chartData";

describe("a chart drawing itself", () => {
  it("draws itself only when it arrived while he watched", () => {
    expect(chartArrivalClass(true)).toBe("chart-arrive");
    expect(chartArrivalClass(false)).toBe("");
  });
});

describe("which side a tab comes from", () => {
  it("comes from the side its tab lies on", () => {
    expect(tabComesFrom(0, 2)).toBe("right");
    expect(tabComesFrom(2, 1)).toBe("left");
    expect(tabComesFrom(1, 1)).toBeNull();
  });
});

describe("a peek folding shut", () => {
  it("folds shut in place only when nothing else opened", () => {
    expect(foldsShut(true, false)).toBe(true);
    expect(foldsShut(true, true)).toBe(false);
    expect(foldsShut(false, false)).toBe(false);
  });
  it("reads less motion from the window", () => {
    expect(wantsLessMotion({ matchMedia: () => ({ matches: true }) })).toBe(true);
    expect(wantsLessMotion({ matchMedia: () => ({ matches: false }) })).toBe(false);
    expect(wantsLessMotion(undefined)).toBe(false);
  });
});

describe("how long the work took", () => {
  it("says seconds, then minutes and seconds", () => {
    expect(workedFor(48)).toBe("48s");
    expect(workedFor(0.4)).toBe("1s");
    expect(workedFor(72)).toBe("1m 12s");
    expect(workedFor(120)).toBe("2m");
  });
  it("puts the time before the count only when it is known", () => {
    expect(stepsLine(3, 48)).toBe("Worked for 48s · 3 steps");
    expect(stepsLine(1, undefined)).toBe("1 step");
  });
});

describe("a chart in ink", () => {
  const spec = (type: ChartSpec["type"], series: number) =>
    ({ type, x: ["a", "b"], series: Array.from({ length: series }, () => ({ data: [1, 2] })) }) as unknown as ChartSpec;
  it("draws one series in ink and keeps the palette for more, and for kinds coloured by part", () => {
    expect(drawsInInk(spec("line", 1))).toBe(true);
    expect(drawsInInk(spec("bar", 2))).toBe(false);
    expect(drawsInInk(spec("pie", 1))).toBe(false);
    expect(drawsInInk(spec("treemap", 1))).toBe(false);
  });
});

describe("a sent message growing out of the composer", () => {
  it("starts at the field's place and size", () => {
    const m = flipFrom({ left: 20, top: 780, width: 300, height: 44 }, { left: 180, top: 400, width: 150, height: 46 });
    expect(m?.x).toBe(-160);
    expect(m?.y).toBe(380);
    expect(m?.sx).toBe(2);
    expect(m?.sy).toBeCloseTo(0.957, 3);
  });
  it("gives up when a box can't be measured", () => {
    expect(flipFrom(null, { left: 0, top: 0, width: 10, height: 10 })).toBeNull();
    expect(flipFrom({ left: 0, top: 0, width: 10, height: 10 }, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
  });
});
