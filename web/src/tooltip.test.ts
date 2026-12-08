import { describe, expect, it } from "vitest";
import { EDGE, GAP, placeTip, sideFor } from "./tooltip";

const WINDOW = { width: 390, height: 800 };
const TIP = { width: 100, height: 30 };
const button = (left: number, top: number) => ({ left, top, width: 36, height: 36 });

describe("where a tooltip goes", () => {
  it("sits above the control when there is room", () => {
    expect(sideFor(button(100, 400), 30, 800)).toBe("above");
    const at = placeTip(button(100, 400), TIP, WINDOW);
    expect(at.side).toBe("above");
    expect(at.top).toBe(400 - GAP - 30);
  });

  it("flips below a control at the top of the window", () => {
    const at = placeTip(button(100, 10), TIP, WINDOW);
    expect(at.side).toBe("below");
    expect(at.top).toBe(10 + 36 + GAP);
  });

  it("stays above when below has no more room than above", () => {
    expect(sideFor({ left: 0, top: 0, width: 20, height: 20 }, 30, 20)).toBe("above");
  });

  it("is centred on the control", () => {
    expect(placeTip(button(182, 400), TIP, WINDOW).left).toBe(182 + 18 - 50);
  });

  it("never leaves the window at either side", () => {
    expect(placeTip(button(0, 400), TIP, WINDOW).left).toBe(EDGE);
    expect(placeTip(button(354, 400), TIP, WINDOW).left).toBe(390 - EDGE - 100);
  });
});
