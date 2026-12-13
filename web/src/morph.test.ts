// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { morph, radiusOf, screenMorph, tapStillCounts } from "./morph";
import { browserAnimatedBack } from "./motion";

describe("which change of screen a card morph takes", () => {
  it("grows a just-tapped card into its chat, and shrinks that chat back into it", () => {
    expect(screenMorph("today", "chat", true, false)).toBe("open");
    expect(screenMorph("chat", "today", false, true)).toBe("back");
  });
  it("leaves every other change to the slide", () => {
    expect(screenMorph("today", "chat", false, false)).toBeNull();  // the Ask bar
    expect(screenMorph("chat", "today", false, false)).toBeNull();  // a chat opened some other way
    expect(screenMorph("chat", "settings", false, true)).toBeNull();
    expect(screenMorph("today", "settings", true, false)).toBeNull();
  });
});

describe("a remembered card tap", () => {
  it("counts only for the change that follows it", () => {
    expect(tapStillCounts(1000, 1030, true)).toBe(true);
    expect(tapStillCounts(1000, 6000, true)).toBe(false);
    expect(tapStillCounts(1000, 1030, false)).toBe(false);
  });
});

describe("the corner the box grows from", () => {
  it("takes the element's own radius, or its first child's when it is square", () => {
    const card = document.createElement("div");
    card.style.borderTopLeftRadius = "18px";  // jsdom keeps the corner only when set by its own name
    const wrapper = document.createElement("div");
    const chart = document.createElement("div");
    chart.style.borderTopLeftRadius = "22px";
    wrapper.append(chart);
    document.body.append(card, wrapper);
    expect(radiusOf(card)).toBe("18px");
    expect(radiusOf(wrapper)).toBe("22px");
  });
});

describe("where the browser can't morph", () => {
  it("does nothing and says so, so the caller changes at once", () => {
    let changed = false;
    expect(morph("open", document.createElement("div"), () => { changed = true; }, () => null)).toBe(false);
    expect(changed).toBe(false);
    expect(document.documentElement.dataset.morph).toBeUndefined();
  });
});

describe("a back swipe the browser animated", () => {
  it("is not animated again", () => {
    expect(browserAnimatedBack({ hasUAVisualTransition: true })).toBe(true);
    expect(browserAnimatedBack({ hasUAVisualTransition: false })).toBe(false);
    expect(browserAnimatedBack({})).toBe(false);
  });
});
