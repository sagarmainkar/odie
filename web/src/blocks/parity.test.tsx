// @vitest-environment jsdom
// The kinds brought from hermes-genui (upnext, calendar, calendar_add, weather, person, quote, suggestions, tasks,
// result), the list's bars, the wider table, details on any block, the board's cap on details, the .ics file and the
// layers Escape steps down.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "./Blocks";
import { relativeDay, nextEvent } from "./Calendar";
import { ChatActions } from "./ChatActions";
import { escapeText, eventUid, icsFile, icsName, whenText } from "./ics";
import { barPercent } from "./List";
import { isTopLayer, popLayer, pushLayer } from "./overlays";
import { readBlocks, type Block } from "./parse";
import { initialsOf, ratingLabel, skyIcon } from "./People";
import { cardIcon } from "./UpNext";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (json: unknown) => readBlocks(JSON.stringify(json), true)!;

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = "";
});

function draw(blocks: Block[]) {
  const send = vi.fn();
  const fill = vi.fn();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(
    <ChatActions.Provider value={{ send, fill, busy: false }}>
      <Blocks blocks={blocks} />
    </ChatActions.Provider>,
  ));
  cleanup = () => act(() => root.unmount());
  return { host, send, fill };
}

describe("reading the new kinds", () => {
  it("reads upnext, keeps 12 items, and leaves out an item without a date", () => {
    const { blocks, dropped } = read([{ type: "upnext", items: [
      { date: "2026-12-19", title: "Kempty Falls", kind: "sightseeing", time: "09:30" },
      { title: "No date" }] }]);
    expect(blocks[0]).toEqual({ type: "upnext", items: [{ date: "2026-12-19", title: "Kempty Falls", kind: "show", time: "09:30" }] });
    expect(dropped.map((d) => d.path)).toEqual(["0.items.1"]);
  });

  it("reads a calendar's events in time order, and drops one with no real date", () => {
    const { blocks } = read([{ type: "calendar", date: "2026-12-19", events: [
      { title: "Lunch", start: "12:30" }, { title: "Walk", start: "2026-12-19T07:30:00" }] }]);
    const cal = blocks[0];
    if (cal.type !== "calendar") throw new Error("not a calendar");
    expect(cal.events.map((e) => [e.start, e.title])).toEqual([["07:30", "Walk"], ["12:30", "Lunch"]]);
    expect(read([{ type: "calendar", date: "19 Dec", events: [] }]).dropped[0].why).toBe("calendar needs date as YYYY-MM-DD");
  });

  it("reads weather, person and quote, and leaves out a link that isn't https", () => {
    const { blocks, dropped } = read([
      { type: "weather", temp: 9, place: "Mussoorie", condition: "Sunny", high: 12, low: 3 },
      { type: "person", name: "Ruskin Bond", role: "Writer", url: "http://example.com" },
      { type: "quote", text: "Lovely view", source: "Google Maps", rating: 4.5 }]);
    expect(blocks.map((b) => b.type)).toEqual(["weather", "person", "quote"]);
    expect(blocks[1]).toEqual({ type: "person", name: "Ruskin Bond", role: "Writer" });
    expect(dropped.map((d) => d.path)).toEqual(["1.url"]);
    expect(read([{ type: "quote", text: "Nice" }]).dropped[0].why).toBe("quote needs a source: the site or person it came from");
  });

  it("reads calendar_add only with a real start, and an end not before it", () => {
    expect(read([{ type: "calendar_add", title: "Ropeway", start: "2026-12-19T16:15", end: "2026-12-19T16:30" }]).blocks).toHaveLength(1);
    expect(read([{ type: "calendar_add", title: "Ropeway", start: "Saturday" }]).blocks).toHaveLength(0);
  });

  it("reads suggestions, tasks and result", () => {
    const { blocks, dropped } = read([
      { type: "suggestions", items: [{ text: "Swap days 2 and 3", reason: "snow on Monday", accept: "Swap them", skip: "Keep it" }] },
      { type: "tasks", items: [{ title: "Book the cab", owner: "Me", status: "doing", priority: "high" }, { title: "Pack", status: "started" }] },
      { type: "result", title: "Draft", body: "Dear host,", sources: [{ label: "Your mail" }] }]);
    expect(blocks.map((b) => b.type)).toEqual(["suggestions", "tasks", "result"]);
    const tasks = blocks[1];
    if (tasks.type !== "tasks") throw new Error("not tasks");
    expect(tasks.items[1].status).toBeUndefined();  // an unknown status reads as none, drawn as to do
    expect(dropped).toEqual([]);
  });

  it("reads a table of 10 columns, and keeps the first 10 of more", () => {
    const columns = Array.from({ length: 11 }, (_, i) => `C${i + 1}`);
    const { blocks, dropped } = read([{ type: "table", columns, rows: [columns.slice(0, 10)] }]);
    const table = blocks[0];
    if (table.type !== "table") throw new Error("not a table");
    expect(table.columns).toHaveLength(10);
    expect(dropped).toHaveLength(1);
  });

  it("reads a list row's bar and the list's max", () => {
    const { blocks } = read([{ type: "list", max: 5, items: [{ title: "Pine Crest", value: "4.5★", bar: 4.5 }] }]);
    expect(blocks[0]).toMatchObject({ max: 5, items: [{ title: "Pine Crest", bar: 4.5 }] });
    expect(barPercent(4.5, 5)).toBe(90);
    expect(barPercent(7, 5)).toBe(100);
    expect(barPercent(3, 0)).toBe(0);
  });
});

describe("details anywhere", () => {
  const info = [{ type: "text", text: "More" }];

  it("puts details on any block but the plain ones, and refuses kinds that can't sit inside details", () => {
    const { blocks, dropped } = read([
      { type: "weather", temp: 9, place: "Mussoorie", info },
      { type: "heading", text: "Day 1", info },
      { type: "list", items: [{ title: "A", info: [{ type: "tabs", tabs: [] }, { type: "text", text: "Kept" }] }] }]);
    expect((blocks[0] as { info?: unknown }).info).toEqual(info);
    expect((blocks[1] as { info?: unknown }).info).toBeUndefined();
    expect(dropped.map((d) => d.why)).toContain("heading takes no details of its own");
    const list = blocks[2];
    if (list.type !== "list") throw new Error("not a list");
    expect(list.items[0].info).toEqual(info.map(() => ({ type: "text", text: "Kept" })));
  });

  it("keeps details on the first 24 items of a board", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ title: `Row ${i}`, info }));
    const { blocks, dropped } = read([{ type: "list", items: rows }, { type: "list", items: rows }, { type: "list", items: rows }]);
    const withInfo = blocks.flatMap((b) => (b.type === "list" ? b.items : [])).filter((item) => item.info);
    expect(withInfo).toHaveLength(24);
    expect(dropped.map((d) => d.why)).toContain("kept details on the first 24 items of the board");
  });

  it("reads a chart's point_info by its own x labels only", () => {
    const { blocks } = read([{ type: "chart", kind: "line", x: ["Day 1", "Day 2"], series: [{ data: [1, 2] }],
      point_info: { "Day 2": info, "Day 9": info } }]);
    const chart = blocks[0];
    if (chart.type !== "chart") throw new Error("not a chart");
    expect(Object.keys(chart.pointInfo ?? {})).toEqual(["Day 2"]);
  });
});

describe("drawing the new kinds", () => {
  it("draws Up next as cards that fill the composer, with a calm icon for the kind", () => {
    const { host, fill } = draw(read([{ type: "upnext", items: [{ date: "2026-12-19", title: "Gun Hill", kind: "show", ask: "How do I get there?" }] }]).blocks);
    const card = host.querySelector<HTMLButtonElement>(".kind-card")!;
    expect(card.textContent).toContain("19");
    expect(card.textContent).toContain("Gun Hill");
    act(() => card.click());
    expect(fill).toHaveBeenCalledWith("How do I get there?");
    expect(cardIcon({ date: "2026-12-19", title: "x", kind: "travel" })).toBe("plane");
    expect(cardIcon({ date: "2026-12-19", title: "x", kind: "show", icon: "pin" })).toBe("pin");
  });

  it("draws a calendar's date, events and week, and opens an event's details on a tap anywhere on it", () => {
    const { host } = draw(read([{ type: "calendar", date: "2026-12-19", events: [
      { title: "Walk", start: "09:30", info: [{ type: "text", text: "Wear boots" }] }, { title: "Lunch", start: "12:30" }],
      week: [{ date: "2026-12-18", count: 0 }, { date: "2026-12-19", count: 2 }] }]).blocks);
    expect(host.querySelectorAll(".cal-events > span")).toHaveLength(2);
    expect(host.querySelectorAll(".cal-week li")).toHaveLength(2);
    act(() => host.querySelector<HTMLElement>(".cal-event-open")!.click());
    expect(host.querySelector(".det-peek")!.textContent).toContain("Wear boots");
  });

  it("draws weather, a person with initials, a quote with stars, and suggestions that send", () => {
    const { host, send } = draw(read([
      { type: "weather", temp: 9, place: "Mussoorie", condition: "Sunny", high: 12, low: 3 },
      { type: "person", name: "Ruskin Bond", role: "Writer" },
      { type: "quote", text: "Lovely view", source: "Google Maps", author: "Asha", rating: 4 },
      { type: "suggestions", items: [{ text: "Swap days", accept: "Swap them", skip: "Keep it" }] }]).blocks);
    expect(host.textContent).toContain("Sunny in Mussoorie");
    expect(host.textContent).toContain("High 12° · 3° tonight");
    expect(host.textContent).toContain("RB");
    expect(host.querySelector("[aria-label='Rated 4 of 5']")).not.toBeNull();
    const accept = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Accept")!;
    act(() => accept.click());
    expect(send).toHaveBeenCalledWith("Swap them");
  });

  it("pins a table's first column", () => {
    const { host } = draw(read([{ type: "table", columns: ["Hotel", "Price"], rows: [["Pine Crest", "₹6,200"]] }]).blocks);
    expect(host.querySelector("tbody td")!.className).toContain("tbl-pin");
    expect(host.querySelector("thead th")!.className).toContain("tbl-pin");
  });

  it("puts a list row's details under it, and keeps its link beside the ⓘ", () => {
    const { host } = draw(read([{ type: "list", items: [{ title: "Valley double", url: "https://www.booking.com/searchresults.html?ss=Mussoorie",
      info: [{ type: "images", images: [{ url: "https://upload.wikimedia.org/wikipedia/commons/a.jpg" }, { url: "https://upload.wikimedia.org/wikipedia/commons/b.jpg" }] }] }] }]).blocks);
    expect(host.querySelector("a")!.getAttribute("href")).toContain("booking.com");
    act(() => host.querySelector<HTMLButtonElement>("[data-info-mark]")!.click());
    expect(host.querySelectorAll(".det-peek .collage-tile")).toHaveLength(2);
  });
});

describe("small decisions", () => {
  it("says when a day is", () => {
    const now = new Date(2026, 11, 17, 11, 0);
    expect(relativeDay("2026-12-17", now)).toBe("Today");
    expect(relativeDay("2026-12-18", now)).toBe("Tomorrow");
    expect(relativeDay("2026-12-19", now)).toBe("Saturday");
    expect(relativeDay("2027-01-02", now)).toBe("Sat 2 Jan");
  });

  it("picks the next event: today the first not ended, another day the first", () => {
    const events = [{ title: "Walk", start: "09:00", end: "10:00" }, { title: "Lunch", start: "12:00" }];
    expect(nextEvent(events, "2026-12-17", new Date(2026, 11, 17, 11, 0))?.title).toBe("Lunch");
    expect(nextEvent(events, "2026-12-19", new Date(2026, 11, 17, 11, 0))?.title).toBe("Walk");
  });

  it("says the sky, the initials and the rating", () => {
    expect(skyIcon("Light rain")).toBe("icloud");
    expect(skyIcon("Clear")).toBe("sun");
    expect(initialsOf("Ada King Lovelace")).toBe("AL");
    expect(initialsOf("Cher")).toBe("C");
    expect(ratingLabel(4.25)).toBe("Rated 4.3 of 5");
  });
});

describe("the .ics file", () => {
  const now = new Date(Date.UTC(2026, 11, 13, 6, 0, 0));

  it("writes a timed event with an hour when it has no end, escaped, CRLF lines", () => {
    const text = icsFile({ type: "calendar_add", title: "Keynote, day 1", start: "2027-03-12T10:00", place: "Hall A" }, now, "x@odie");
    expect(text).toContain("DTSTART:20270312T100000\r\n");
    expect(text).toContain("DTEND:20270312T110000\r\n");
    expect(text).toContain("SUMMARY:Keynote\\, day 1\r\n");
    expect(text).toContain("LOCATION:Hall A\r\n");
    expect(text).toContain("DTSTAMP:20261213T060000Z\r\n");
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });

  it("writes an all-day event with the day after its last day as the end", () => {
    const text = icsFile({ type: "calendar_add", title: "Trip", start: "2027-03-12", end: "2027-03-14" }, now, "x@odie");
    expect(text).toContain("DTSTART;VALUE=DATE:20270312\r\n");
    expect(text).toContain("DTEND;VALUE=DATE:20270315\r\n");
  });

  it("folds long lines at 75 bytes", () => {
    const text = icsFile({ type: "calendar_add", title: "A".repeat(200), start: "2027-03-12" }, now, "x@odie");
    for (const line of text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("names, ids and words", () => {
    expect(escapeText("a;b\nc")).toBe("a\\;b\\nc");
    expect(icsName("Talk: AI/ML?")).toBe("Talk- AI-ML-.ics");
    const ev = { type: "calendar_add" as const, title: "Ropeway", start: "2026-12-19T16:15" };
    expect(eventUid(ev)).toBe(eventUid({ ...ev }));
    expect(eventUid(ev)).toMatch(/@odie$/);
    expect(whenText({ start: "2027-03-12T10:00", end: "2027-03-12T11:00" })).toBe("2027-03-12 10:00–11:00");
  });
});

describe("layers", () => {
  it("lets only the top layer take Escape", () => {
    const details = pushLayer();
    const photo = pushLayer();
    expect(isTopLayer(photo)).toBe(true);
    expect(isTopLayer(details)).toBe(false);
    popLayer(photo);
    expect(isTopLayer(details)).toBe(true);
    popLayer(details);
  });
});
