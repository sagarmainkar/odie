// @vitest-environment jsdom
// Details as drawn: an ⓘ only on items that carry them, a sheet on a phone and a popover on a wide window, closed by
// Escape, the ✕ and a press outside, with focus moving in and back to the ⓘ. Also the tabs' keys and the compact tile.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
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

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = "";
});

function mount(json: unknown, width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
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
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");

/** Lets framer-motion finish its exit, so a closed layer leaves the page. */
async function settle() {
  await act(async () => { await new Promise((done) => setTimeout(done, 400)); });
}

describe("details", () => {
  it("draws an ⓘ only on the row that has details, named after it", () => {
    mount(LIST, 390);
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual(["Details: Hotel Sunrise"]);
    expect(marks()[0].getAttribute("aria-expanded")).toBe("false");
  });

  it("opens a sheet on a phone, focus on its title, the facts and the button inside; Escape closes it", async () => {
    mount(LIST, 390);
    const mark = marks()[0];
    act(() => mark.click());
    const sheet = dialog()!;
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(sheet.className).toContain("details-sheet");
    expect(sheet.textContent).toContain("Rooftop with a valley view.");
    expect(sheet.querySelector("dl")?.textContent).toContain("Check-in12:00");
    expect(document.activeElement?.textContent).toBe("Hotel Sunrise");
    expect(mark.getAttribute("aria-expanded")).toBe("true");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(mark);
  });

  it("sends from a button inside, as any button does", () => {
    const { send } = mount(LIST, 390);
    act(() => marks()[0].click());
    const button = Array.from(dialog()!.querySelectorAll("button")).find((b) => b.textContent?.includes("Tell me more"))!;
    act(() => button.click());
    expect(send).toHaveBeenCalledWith("More on Hotel Sunrise");
  });

  it("opens a popover on a wide window; a press outside closes it, and so does the ✕", async () => {
    const { send } = mount(LIST, 1280);
    act(() => marks()[0].click());
    expect(dialog()!.getAttribute("aria-modal")).toBe("false");
    expect(dialog()!.className).toContain("details-pop");
    expect(dialog()!.style.visibility).toBe("visible");
    act(() => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    await settle();
    expect(dialog()).toBeNull();
    act(() => marks()[0].click());
    act(() => (dialog()!.querySelector("[aria-label='Close details']") as HTMLButtonElement).click());
    await settle();
    expect(dialog()).toBeNull();
    expect(send).not.toHaveBeenCalled();  // the ⓘ never taps the row under it
  });

  it("puts a stop's time and place under the panel's title", () => {
    mount([{ type: "timeline", groups: [{ label: "Day 1", items: [
      { time: "10:00", title: "Kempty Falls", place: "Mussoorie", info: [{ type: "text", text: "Free entry" }] }] }] }], 390);
    act(() => marks()[0].click());
    expect(dialog()!.textContent).toContain("10:00 · Mussoorie");
  });

  it("draws an ⓘ on a table row, a tile, a kpi card and a chart", () => {
    const info = [{ type: "text", text: "More" }];
    mount([
      { type: "table", columns: ["Phone", "Price"], rows: [{ cells: ["Pixel", "₹44,999"], info }, ["Galaxy", "₹42,999"]] },
      { type: "tiles", items: [{ title: "Gion", info }, { title: "Arashiyama" }] },
      { type: "kpis", items: [{ label: "Revenue", value: 72275, info }] },
      { type: "chart", kind: "bar", title: "Revenue", x: ["Q1", "Q2"], series: [{ data: [1, 2] }], info }], 390);
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual([
      "Details: Pixel", "Details: Gion", "Details: Revenue", "Details: Revenue"]);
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
