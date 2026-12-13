import { describe, expect, it } from "vitest";
import { arrangeDetails, detailsLabel, detailsMode, isFacts, panelWidth, placePanel } from "./detailsLayout";
import type { Block, Photo } from "./parse";

const view = { left: 0, top: 0, width: 1280, height: 800 };
const board = { left: 0, top: 0, width: 900, height: 1200 };
const panel = { width: 340, height: 420 };
const text: Block = { type: "text", text: "Hi" };
const facts: Block = { type: "table", columns: ["", ""], rows: [["Entry", "Free"], ["Hours", "8-5"]] };
const link: Block = { type: "link", text: "Directions", url: "https://maps.example.com" };
const button: Block = { type: "button", label: "More", run: "Tell me more" };
const photos: Photo[] = [1, 2, 3, 4].map((n) => ({ url: `https://upload.wikimedia.org/p${n}.jpg` }));
const images: Block = { type: "images", images: photos };

describe("details layout", () => {
  it("opens a panel on a board 560px or wider and a peek on a narrower one", () => {
    expect(detailsMode(358)).toBe("peek");
    expect(detailsMode(559)).toBe("peek");
    expect(detailsMode(560)).toBe("panel");
    expect(detailsMode(1180)).toBe("panel");
  });

  it("places the panel right of the ⓘ, else left, in board coordinates", () => {
    expect(placePanel({ left: 40, top: 100, width: 22, height: 22 }, board, panel, view)).toEqual({ side: "right", left: 76, top: 87 });
    expect(placePanel({ left: 860, top: 100, width: 22, height: 22 }, board, panel, view)).toEqual({ side: "left", left: 506, top: 87 });
  });

  it("places the panel below or above when neither side has room", () => {
    const narrow = { left: 0, top: 0, width: 600, height: 1200 };
    const wide = { width: 480, height: 300 };
    const below = placePanel({ left: 290, top: 100, width: 22, height: 22 }, narrow, wide, view)!;
    expect(below.side).toBe("below");
    expect(below.top).toBeGreaterThan(122);
    const above = placePanel({ left: 290, top: 700, width: 22, height: 22 }, narrow, wide, view)!;
    expect(above.side).toBe("above");
    expect(above.top + 300).toBeLessThanOrEqual(700);
  });

  it("finds no room when the panel is taller than the board, so the details open inline", () => {
    expect(placePanel({ left: 40, top: 100, width: 22, height: 22 }, { left: 0, top: 0, width: 600, height: 300 }, panel, view)).toBeNull();
  });

  it("keeps the panel inside the window when the ⓘ is near its foot", () => {
    const spot = placePanel({ left: 40, top: 760, width: 22, height: 22 }, board, panel, view)!;
    expect(spot.top + panel.height).toBeLessThanOrEqual(792);
  });

  it("measures from the board's corner, wherever the board sits on the page", () => {
    const moved = { left: 100, top: 50, width: 900, height: 1200 };
    expect(placePanel({ left: 140, top: 150, width: 22, height: 22 }, moved, panel, view)).toEqual({ side: "right", left: 76, top: 87 });
  });

  it("tells a facts table from a table with headers", () => {
    expect(isFacts(facts)).toBe(true);
    expect(isFacts({ type: "table", columns: ["Before", "After"], rows: [["a", "b"]] })).toBe(false);
    expect(isFacts({ ...facts, caption: "Hours" } as Block)).toBe(false);
  });

  it("is wider with a chart or a real table inside", () => {
    expect(panelWidth([text, facts])).toBe(340);
    expect(panelWidth([{ type: "section", collapsed: false, children: [{ type: "table", columns: ["A", "B"], rows: [["1", "2"]] }] }])).toBe(480);
  });

  it("puts the facts where the table was and the closing links and buttons in a row", () => {
    expect(arrangeDetails([text, facts, text, link, button])).toEqual({
      body: [text, text], facts: [["Entry", "Free"], ["Hours", "8-5"]], factsAt: 1, actions: [link, button] });
    expect(arrangeDetails([text, link, text])).toEqual({ body: [text, link, text], actions: [] });
  });

  it("turns the photos the details start with into the collage, and only those", () => {
    expect(arrangeDetails([images, text, link])).toEqual({ collage: photos, body: [text], actions: [link] });
    expect(arrangeDetails([text, images]).collage).toBeUndefined();
    const one: Block = { type: "image", url: "https://upload.wikimedia.org/a.jpg", caption: "Falls" };
    expect(arrangeDetails([one, images, text]).collage).toEqual([{ url: "https://upload.wikimedia.org/a.jpg", caption: "Falls" }, ...photos]);
  });

  it("names the details once", () => {
    expect(detailsLabel("Kempty Falls")).toBe("Details: Kempty Falls");
    expect(detailsLabel("Details")).toBe("Details");
  });
});
