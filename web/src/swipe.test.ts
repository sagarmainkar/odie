import { describe, expect, it } from "vitest";
import { swipeAction, swipeIntent } from "./swipe";
import { swipesAway, type NeedAction } from "./needs";

describe("a finger's first move on a Pulse card", () => {
  it("waits for 10px, then reads sideways as a swipe and anything else as a scroll", () => {
    expect(swipeIntent(4, 2)).toBe("wait");
    expect(swipeIntent(12, 3)).toBe("swipe");
    expect(swipeIntent(-12, 3)).toBe("swipe");
    expect(swipeIntent(3, 14)).toBe("scroll");
    expect(swipeIntent(9, -9)).toBe("wait");
    expect(swipeIntent(10, 10)).toBe("scroll");  // a diagonal stays the page's
  });
});

describe("letting go of a swiped card", () => {
  const card = 340;
  it("acts past 35% of the width: left is Later, right is Done", () => {
    expect(swipeAction({ dx: -150, dy: 0, velocity: -0.1, width: card })).toBe("later");
    expect(swipeAction({ dx: 130, dy: 4, velocity: 0.1, width: card })).toBe("done");
  });
  it("springs back short of that", () => {
    expect(swipeAction({ dx: 80, dy: 0, velocity: 0.1, width: card })).toBe("none");
  });
  it("acts on a fast flick however short, but not a flick back, a slid tap, or a mostly vertical move", () => {
    expect(swipeAction({ dx: 40, dy: 0, velocity: 0.9, width: card })).toBe("done");
    expect(swipeAction({ dx: 200, dy: 0, velocity: -0.9, width: card })).toBe("none");
    expect(swipeAction({ dx: 10, dy: 0, velocity: 2, width: card })).toBe("none");
    expect(swipeAction({ dx: 120, dy: 200, velocity: 0.1, width: card })).toBe("none");
  });
});

describe("which buttons a swipe can stand for", () => {
  const b = (action: string) => ({ label: "x", action }) as NeedAction;
  it("only moves that close the card at once", () => {
    expect(swipesAway(b("dismiss"))).toBe(true);
    expect(swipesAway(b("later"))).toBe(true);
    expect(swipesAway(b("merge"))).toBe(false);
    expect(swipesAway(b("chat"))).toBe(false);
    expect(swipesAway(b("show_output"))).toBe(false);
    expect(swipesAway(undefined)).toBe(false);
  });
});
