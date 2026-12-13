import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canSlideScreens, risesIn, slideDirection, staggerDelay } from "./motion";

const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");

describe("risesIn", () => {
  it("moves only what arrived while the chat was open", () => {
    expect(risesIn({ fresh: true })).toBe(true);
    expect(risesIn({})).toBe(false);
    expect(risesIn({ fresh: false })).toBe(false);
  });
});

describe("staggerDelay", () => {
  it("starts pieces 40ms apart, the sixth and later together", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9].map(staggerDelay)).toEqual([40, 80, 120, 160, 200, 240, 240, 240]);
  });
  it("never holds a piece back more than 240ms", () => {
    for (let n = 0; n < 50; n += 1) expect(staggerDelay(n)).toBeLessThanOrEqual(240);
  });
  it("matches the delays the stylesheet gives a board's pieces", () => {
    for (let n = 1; n <= 5; n += 1) {
      const rule = new RegExp(`> :nth-child\\(${n}\\) \\{ animation-delay: (\\d+)ms; \\}`).exec(css);
      expect(Number(rule?.[1])).toBe(staggerDelay(n - 1));
    }
    expect(css).toContain(`animation-delay: ${staggerDelay(5)}ms; }`);
  });
});

describe("canSlideScreens", () => {
  const doc = { startViewTransition: () => undefined };
  const motionOk = { matchMedia: () => ({ matches: false }) };
  const lessMotion = { matchMedia: () => ({ matches: true }) };
  it("slides where the browser has view transitions", () => {
    expect(canSlideScreens(doc, motionOk)).toBe(true);
  });
  it("changes at once with reduced motion, without the API, or with no page", () => {
    expect(canSlideScreens(doc, lessMotion)).toBe(false);
    expect(canSlideScreens({}, motionOk)).toBe(false);
    expect(canSlideScreens(undefined, undefined)).toBe(false);
  });
});

describe("slideDirection", () => {
  it("slides forward to the right of Today, Chat, Settings and back to the left", () => {
    expect(slideDirection("today", "chat")).toBe("forward");
    expect(slideDirection("settings", "today")).toBe("back");
    expect(slideDirection("chat", "brain")).toBe("forward");
  });
});

describe("the motion tokens", () => {
  it("are the spec's curves and durations", () => {
    expect(css).toContain("--ease-out: cubic-bezier(0.19, 1, 0.22, 1);");
    expect(css).toContain("--ease-std: cubic-bezier(0.4, 0, 0.2, 1);");
    expect(css).toContain(":root { --dur-fast: 150ms; --dur: 300ms; --dur-enter: 450ms; }");
  });
});
