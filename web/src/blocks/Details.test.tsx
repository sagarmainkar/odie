// @vitest-environment jsdom
// Details as drawn: an ⓘ only on items that carry them; an inline peek under the item on a narrow board and an anchored
// panel beside the ⓘ on a wide one (as hermes-genui's core/info), closed by Escape (a photo opened large first), the ✕
// and a press outside, with focus moving to the title and back to the ⓘ. Also the tabs' keys and the compact tile.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FOLD_MS } from "../motion";
import { Blocks } from "./Blocks";
import { ChatActions } from "./ChatActions";
import { List } from "./List";
import { parseBlocks } from "./parse";
import { tabAfterKey } from "./tabKeys";
import { showsPhoto } from "./tileLook";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LIST = [{ type: "list", items: [
  { title: "Hotel Sunrise", value: "₹4,200", info: [
    { type: "text", text: "Rooftop with a valley view." },
    { type: "table", columns: ["", ""], rows: [["Check-in", "12:00"], ["Breakfast", "Included"]] },
    { type: "button", label: "Tell me more", run: "More on Hotel Sunrise" }] },
  { title: "Pine View", value: "₹3,500" }] }];

const PHOTOS = [1, 2, 3, 4, 5].map((n) => ({ url: `https://upload.wikimedia.org/wikipedia/commons/p${n}.jpg`, caption: `Photo ${n}` }));
const TIMELINE = [{ type: "timeline", groups: [{ label: "Day 1", items: [
  { time: "10:00", title: "Kempty Falls", place: "Mussoorie", info: [
    { type: "images", images: PHOTOS }, { type: "weather", temp: 18, place: "Kempty", condition: "Sunny" }] },
  { time: "13:00", title: "Lunch" }] }] }];

const realRect = Element.prototype.getBoundingClientRect;
let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = "";
  Element.prototype.getBoundingClientRect = realRect;
});

const box = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) }) as DOMRect;

/** A board `width` wide (jsdom lays nothing out): the board at the page's corner, every ⓘ at x 40 y 100, the panel
 *  340×300. */
function layOut(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: Math.max(width, 390) });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.classList.contains("blocks")) return box(0, 0, width, 1200);
    if (this.hasAttribute("data-info-mark")) return box(40, 100, 22, 22);
    if (this.classList.contains("det-panel")) return box(0, 0, 340, 300);
    return box(0, 0, 0, 0);
  };
}

function mount(json: unknown, width: number) {
  layOut(width);
  const send = vi.fn();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(
    <ChatActions.Provider value={{ send, fill: () => {}, busy: false }}>
      <Blocks blocks={parseBlocks(JSON.stringify(json))!} />
    </ChatActions.Provider>,
  ));
  cleanup = () => act(() => root.unmount());
  return { host, send };
}

const marks = () => Array.from(document.querySelectorAll<HTMLButtonElement>("[data-info-mark]"));
// An open peek; one that is folding shut (data-closing, for FOLD_MS) no longer counts.
const peek = () => document.querySelector<HTMLElement>(".det-fold:not([data-closing]) .det-peek");
const panel = () => document.querySelector<HTMLElement>(".det-panel");
const escape = () => act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });

describe("details", () => {
  it("draws an ⓘ only on the row that has details, named after it", () => {
    mount(LIST, 358);
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual(["Details: Hotel Sunrise"]);
    expect(marks()[0].getAttribute("aria-expanded")).toBe("false");
  });

  it("opens a peek under the row on a narrow board, focus on its title, the facts and the button inside; Escape closes it", async () => {
    mount(LIST, 358);
    const mark = marks()[0];
    act(() => mark.click());
    const shown = peek()!;
    expect(shown.getAttribute("role")).toBe("region");
    expect(shown.getAttribute("aria-label")).toBe("Details: Hotel Sunrise");
    expect(document.querySelector("[role=dialog]")).toBeNull();  // nothing floats, no sheet
    expect(shown.textContent).toContain("Rooftop with a valley view.");
    expect(shown.querySelector("dl")?.textContent).toContain("Check-in12:00");
    expect(shown.querySelector(".det-actions")?.textContent).toContain("Tell me more");
    expect(document.activeElement?.textContent).toBe("Hotel Sunrise");
    expect(mark.getAttribute("aria-expanded")).toBe("true");
    // In reading order: right after the row it belongs to, before the next row.
    const text = document.querySelector(".blocks")!.textContent!;
    expect(text.indexOf("Rooftop")).toBeLessThan(text.indexOf("Pine View"));
    expect(text.indexOf("Rooftop")).toBeGreaterThan(text.indexOf("Hotel Sunrise"));
    escape();
    expect(peek()).toBeNull();
    // It folds shut in place, then leaves the page.
    expect(document.querySelector(".det-fold[data-closing]")).not.toBeNull();
    await act(() => new Promise((done) => setTimeout(done, FOLD_MS + 20)));
    expect(document.querySelector(".det-peek")).toBeNull();
  });

  it("sends from a button inside, as any button does", () => {
    const { send } = mount(LIST, 358);
    act(() => marks()[0].click());
    const button = Array.from(peek()!.querySelectorAll("button")).find((b) => b.textContent?.includes("Tell me more"))!;
    act(() => button.click());
    expect(send).toHaveBeenCalledWith("More on Hotel Sunrise");
  });

  it("holds one open detail per board: opening another closes the first, the ⓘ again closes it", () => {
    mount([{ type: "list", items: [
      { title: "A", info: [{ type: "text", text: "About A" }] },
      { title: "B", info: [{ type: "text", text: "About B" }] }] }], 358);
    act(() => marks()[0].click());
    act(() => marks()[1].click());
    expect(document.querySelectorAll(".det-peek")).toHaveLength(1);
    expect(peek()!.textContent).toContain("About B");
    act(() => marks()[1].click());
    expect(peek()).toBeNull();
  });

  it("opens a panel beside the ⓘ on a wide board, with its notch; a press outside closes it, and so does the ✕", () => {
    const { send } = mount(LIST, 900);
    act(() => marks()[0].click());
    const shown = panel()!;
    expect(shown.getAttribute("role")).toBe("dialog");
    expect(shown.getAttribute("aria-modal")).toBe("false");
    expect(shown.parentElement?.classList.contains("blocks")).toBe(true);  // in the board, so it scrolls with it
    expect(shown.dataset.side).toBe("right");
    expect(shown.style.visibility).toBe("");
    expect(shown.style.left).toBe("76px");
    expect(shown.style.getPropertyValue("--det-notch")).toBe("24px");
    expect(shown.querySelector(".det-panel-notch")).not.toBeNull();
    expect(peek()).toBeNull();
    expect(document.activeElement?.textContent).toBe("Hotel Sunrise");
    act(() => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(marks()[0]);
    act(() => marks()[0].click());
    act(() => (panel()!.querySelector("[aria-label='Close details']") as HTMLButtonElement).click());
    expect(panel()).toBeNull();
    expect(send).not.toHaveBeenCalled();  // the ⓘ never taps the row under it
  });

  it("falls back to the peek on a wide board with no room for the panel", () => {
    mount(LIST, 900);
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.classList.contains("blocks")) return box(0, 0, 900, 200);  // shorter than the panel
      if (this.hasAttribute("data-info-mark")) return box(40, 100, 22, 22);
      if (this.classList.contains("det-panel")) return box(0, 0, 340, 300);
      return box(0, 0, 0, 0);
    };
    act(() => marks()[0].click());
    expect(panel()).toBeNull();
    expect(peek()!.textContent).toContain("Rooftop");
  });

  it("puts a stop's time and place under the title, and a tap anywhere on the stop opens it", () => {
    mount(TIMELINE, 358);
    const stop = document.querySelector<HTMLElement>("[data-stop]")!;
    act(() => stop.click());
    expect(peek()!.textContent).toContain("10:00 · Mussoorie");
    expect(peek()!.textContent).toContain("Sunny in Kempty");
  });

  it("draws the photos details start with as a collage: two and +3 in the peek, opened out to all, one opened large; Escape closes the photo first", () => {
    mount(TIMELINE, 358);
    act(() => marks()[0].click());
    const tiles = () => Array.from(peek()!.querySelectorAll<HTMLButtonElement>(".collage-tile"));
    expect(tiles()).toHaveLength(2);
    expect(tiles()[1].textContent).toBe("+3");
    act(() => tiles()[1].click());
    expect(tiles()).toHaveLength(5);
    expect(peek()!.textContent).toContain("Fewer photos");
    act(() => tiles()[2].click());
    const large = document.querySelector<HTMLElement>(".photo-large")!;
    expect(large.querySelector("img")!.getAttribute("src")).toBe(PHOTOS[2].url);
    escape();
    expect(document.querySelector(".photo-large")).toBeNull();
    expect(peek()).not.toBeNull();  // the details stay: one layer per Escape
    escape();
    expect(peek()).toBeNull();
  });

  it("draws one large and two small with +N in the panel", () => {
    mount(TIMELINE, 900);
    act(() => marks()[0].click());
    const tiles = Array.from(panel()!.querySelectorAll(".collage-tile"));
    expect(tiles).toHaveLength(3);
    expect(tiles[2].textContent).toBe("+2");
    expect(panel()!.querySelector(".collage-3")).not.toBeNull();
  });

  it("puts a strip's open details after the strip, and a table row's in a row of their own under it", () => {
    const info = [{ type: "text", text: "More here" }];
    mount([
      { type: "upnext", items: [
        { date: "2026-12-19", title: "Kempty Falls", kind: "sight", info },
        { date: "2026-12-19", title: "Mall Road", kind: "walk" }] },
      { type: "table", columns: ["Hotel", "Price"], rows: [{ cells: ["Sunrise", "₹4,200"], info }, ["Pine", "₹3,500"]] }], 358);
    act(() => marks()[0].click());
    const strip = document.querySelector("[data-block=upnext]")!;
    expect(strip.querySelector(".det-peeks .det-peek")).not.toBeNull();
    act(() => marks()[1].click());
    const row = document.querySelector(".tbl-peek-row")!;
    expect(row.previousElementSibling!.textContent).toContain("Sunrise");
    expect(row.querySelector("td")!.getAttribute("colspan")).toBe("2");
  });

  it("draws an ⓘ on a table row, a tile, a kpi card, a chart, a checklist item, an Up next card, a calendar event and a photo", () => {
    const info = [{ type: "text", text: "More" }];
    mount([
      { type: "table", columns: ["Phone", "Price"], rows: [{ cells: ["Pixel", "₹44,999"], info }, ["Galaxy", "₹42,999"]] },
      { type: "tiles", items: [{ title: "Gion", info }, { title: "Arashiyama" }] },
      { type: "kpis", items: [{ label: "Revenue", value: 72275, info }] },
      { type: "chart", kind: "bar", title: "Revenue", x: ["Q1", "Q2"], series: [{ data: [1, 2] }], info },
      { type: "checklist", items: [{ text: "Passport", info }, "Charger"] },
      { type: "upnext", items: [{ date: "2026-12-19", title: "Kempty Falls", info }] },
      { type: "calendar", date: "2026-12-19", events: [{ start: "10:00", title: "Falls", info }] },
      { type: "images", images: [{ url: PHOTOS[0].url, caption: "Lake", info }] }], 358);
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual([
      "Details: Pixel", "Details: Gion", "Details: Revenue", "Details: Revenue", "Details: Passport", "Details: Kempty Falls",
      "Details: Falls", "Details: Lake"]);
  });

  it("opens a chart's details by point from the row of its labels", () => {
    mount([{ type: "chart", kind: "line", title: "Cost", x: ["Day 1", "Day 2"], series: [{ data: [1, 2] }],
      point_info: { "Day 2": [{ type: "text", text: "Taxi to Dhanaulti" }] } }], 358);
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual(["Details: Day 2"]);
    act(() => marks()[0].click());
    expect(peek()!.textContent).toContain("Taxi to Dhanaulti");
  });

  it("draws no ⓘ for a list drawn outside a reply's blocks (nothing there can draw the details)", () => {
    const list = parseBlocks(JSON.stringify(LIST))![0];
    if (list.type !== "list") throw new Error("not a list");
    const html = renderToStaticMarkup(<List {...list} />);
    expect(html).toContain("Hotel Sunrise");
    expect(html).not.toContain("data-info-mark");
  });
});

describe("tabs", () => {
  it("shows only the picked tab, and moves with the arrow keys", () => {
    const { host } = mount([{ type: "tabs", tabs: [
      { label: "Rent", children: [{ type: "text", text: "Rent is ₹45,000" }] },
      { label: "Buy", children: [{ type: "text", text: "EMI is ₹52,000" }] }] }], 390);
    const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>("[role=tab]"));
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(host.querySelector("[role=tabpanel]")!.textContent).toBe("Rent is ₹45,000");
    act(() => { tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(host.querySelector("[role=tabpanel]")!.textContent).toBe("EMI is ₹52,000");
    expect(document.activeElement).toBe(host.querySelectorAll("[role=tab]")[1]);
  });

  it("wraps at the ends", () => {
    expect(tabAfterKey(2, 3, "ArrowRight")).toBe(0);
    expect(tabAfterKey(0, 3, "ArrowLeft")).toBe(2);
    expect(tabAfterKey(1, 3, "End")).toBe(2);
    expect(tabAfterKey(1, 3, "Enter")).toBe(1);
  });
});

describe("tiles", () => {
  it("draws a tile without a picture as a compact card, and one with a picture as a cover", () => {
    expect(showsPhoto({ title: "Gion", image: "https://x.example/g.jpg" }, false)).toBe(true);
    expect(showsPhoto({ title: "Gion", image: "https://x.example/g.jpg" }, true)).toBe(false);
    expect(showsPhoto({ title: "Gion", icon: "moon" }, false)).toBe(false);
    const { host } = mount([{ type: "tiles", items: [{ title: "Gion", icon: "moon" }, { title: "Arashiyama", image: "https://x.example/a.jpg" }] }], 390);
    const [compact, cover] = Array.from(host.querySelectorAll("button"));
    expect(compact.className).not.toContain("aspect-");
    expect(cover.className).toContain("aspect-[1/1.08]");
  });
});
