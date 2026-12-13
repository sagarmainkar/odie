import { describe, expect, it } from "vitest";
import { arrangeDetails, detailsLook, isFacts, placePopover, popoverWidth } from "./detailsLayout";
import type { Block } from "./parse";

const view = { left: 0, top: 0, width: 1280, height: 800 };
const text: Block = { type: "text", text: "Hi" };
const facts: Block = { type: "table", columns: ["", ""], rows: [["Entry", "Free"], ["Hours", "8-5"]] };
const link: Block = { type: "link", text: "Directions", url: "https://maps.example.com" };
const button: Block = { type: "button", label: "More", run: "Tell me more" };

describe("details layout", () => {
  it("opens a sheet on a phone and a popover from 640px", () => {
    expect(detailsLook(390)).toBe("sheet");
    expect(detailsLook(639)).toBe("sheet");
    expect(detailsLook(640)).toBe("popover");
    expect(detailsLook(1280)).toBe("popover");
  });

  it("places the popover right of the ⓘ, else left, else below, else nowhere", () => {
    const size = { width: 340, height: 300 };
    expect(placePopover({ left: 300, top: 200, width: 36, height: 36 }, size, view)).toEqual({ side: "right", left: 344, top: 194 });
    expect(placePopover({ left: 1200, top: 200, width: 36, height: 36 }, size, view)).toEqual({ side: "left", left: 852, top: 194 });
    const wide = { width: 900, height: 200 };
    expect(placePopover({ left: 600, top: 100, width: 36, height: 36 }, wide, view)).toEqual({ side: "below", left: 168, top: 144 });
    expect(placePopover({ left: 300, top: 200, width: 36, height: 36 }, { width: 340, height: 900 }, view)).toBeNull();
  });

  it("keeps the popover inside the window when the ⓘ is near the foot", () => {
    const spot = placePopover({ left: 300, top: 760, width: 36, height: 36 }, { width: 340, height: 300 }, view)!;
    expect(spot.top + 300).toBeLessThanOrEqual(792);
  });

  it("tells a facts table from a table with headers", () => {
    expect(isFacts(facts)).toBe(true);
    expect(isFacts({ type: "table", columns: ["Before", "After"], rows: [["a", "b"]] })).toBe(false);
    expect(isFacts({ ...facts, caption: "Hours" } as Block)).toBe(false);
  });

  it("is wider with a chart or a real table inside", () => {
    expect(popoverWidth([text, facts])).toBe(340);
    expect(popoverWidth([{ type: "section", collapsed: false, children: [{ type: "table", columns: ["A", "B"], rows: [["1", "2"]] }] }])).toBe(480);
  });

  it("puts the facts where the table was and the closing links and buttons in a row", () => {
    expect(arrangeDetails([text, facts, text, link, button])).toEqual({
      body: [text, text], facts: [["Entry", "Free"], ["Hours", "8-5"]], factsAt: 1, actions: [link, button] });
    expect(arrangeDetails([text, link, text])).toEqual({ body: [text, link, text], actions: [] });
  });
});
