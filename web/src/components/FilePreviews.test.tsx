// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Media } from "../media";
import { FileCard } from "./FileCard";
import { pagesWord } from "./FileRow";
import { AudioCard, VideoCard } from "./InlineMedia";
import { whyNot } from "./usePdf";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const page: Media = { id: "a1b2c3d4e5f60718", kind: "file", title: "Goa", mime: "text/html", size: 45056, created: 0, filename: "Goa weekend.html" };

let root: Root | null = null;
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function draw(card: React.ReactNode): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(card));
  return host;
}

const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const fullPage = () => document.querySelector("[data-page-view]");

/** The page in the full view says something to the app, as its helper script does. */
function say(message: object, from: Window | null = fullPage()!.querySelector("iframe")!.contentWindow) {
  act(() => { window.dispatchEvent(new MessageEvent("message", { data: { odiePage: true, ...message }, source: from })); });
}

describe("a web page's card", () => {
  it("shows the page in a locked frame that takes no taps, and opens it full screen", () => {
    const host = draw(<FileCard m={page} />);
    const peek = host.querySelector("iframe")!;
    expect(peek.getAttribute("src")).toBe("/api/media/a1b2c3d4e5f60718/page");
    expect(peek.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(peek.className).toContain("pointer-events-none");
    act(() => button("Open Goa weekend.html full screen")!.click());
    const live = fullPage()!.querySelector("iframe")!;
    expect(live.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(live.className).not.toContain("pointer-events-none");
    act(() => button("Close")!.click());
    expect(fullPage()).toBeNull();
  });

  it("offers web loads only when something was held back, and names a link before it opens", async () => {
    const asked = vi.fn(async () => Response.json({ pass: "fresh" }));
    vi.stubGlobal("fetch", asked);
    draw(<FileCard m={page} />);
    act(() => button("Full screen")!.click());
    expect(fullPage()!.textContent).not.toContain("Load from the web");
    say({ kind: "held-back" });
    const load = Array.from(fullPage()!.querySelectorAll("button")).find((b) => b.textContent === "Load from the web")!;
    await act(async () => { load.click(); await new Promise((done) => setTimeout(done, 0)); });
    expect(asked).toHaveBeenCalledWith("/api/media/a1b2c3d4e5f60718/page/web", { method: "POST" });
    expect(fullPage()!.querySelector("iframe")!.getAttribute("src")).toBe("/api/media/a1b2c3d4e5f60718/page?web=fresh");
    say({ kind: "link", href: "https://example.com/trains" });
    const link = fullPage()!.querySelector<HTMLAnchorElement>('a[target="_blank"]')!;
    expect(link.textContent).toBe("Open example.com");
    expect(link.href).toBe("https://example.com/trains");
  });

  it("listens to its own frame only, and closes on Escape from inside it", () => {
    draw(<FileCard m={page} />);
    act(() => button("Full screen")!.click());
    say({ kind: "escape" }, window);
    expect(fullPage()).not.toBeNull();
    say({ kind: "escape" });
    expect(fullPage()).toBeNull();
  });
});

describe("a PDF's row", () => {
  it("opens instead of downloading, and says its pages once they're known", () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });  // never near: nothing is fetched
    const host = draw(<FileCard m={{ ...page, mime: "application/pdf", filename: "invoice.pdf" }} />);
    expect(host.querySelector('button[aria-label="Open invoice.pdf, PDF · 44 KB"]')).not.toBeNull();
    expect(host.querySelector("a[download]")).toBeNull();
    expect([pagesWord(0), pagesWord(1), pagesWord(3)]).toEqual(["", "1 page", "3 pages"]);
  });

  it("says why a PDF didn't open", () => {
    expect(whyNot({ name: "PasswordException" })).toContain("password");
    expect(whyNot({ name: "InvalidPDFException" })).toContain("damaged");
    expect(whyNot({ name: "ResponseException", status: 404 })).toBe("This file isn't on Odie any more.");
    expect(whyNot(new Error("network"))).toContain("try again");
  });
});

describe("a file with no preview", () => {
  it("stays a download", () => {
    const host = draw(<FileCard m={{ ...page, filename: "budget.xlsx" }} />);
    expect(host.querySelector('a[download="budget.xlsx"]')).not.toBeNull();
  });
});

describe("sound and video", () => {
  it("draws the sound's own bars and its length once Odie has read them", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ duration: 84, peaks: [0.2, 1, 0.5] })));
    const host = draw(<AudioCard m={{ ...page, kind: "audio", filename: "raga.mp3" }} />);
    await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
    expect(host.querySelectorAll('[role="slider"] > span').length).toBe(3);
    expect(host.textContent).toContain("1:24");
    expect(button("Play raga.mp3")).not.toBeNull();
  });

  it("plays a video over the whole screen, with the browser's controls", () => {
    draw(<VideoCard m={{ ...page, kind: "video", filename: "sunrise.mp4" }} />);
    act(() => button("Play sunrise.mp4")!.click());
    const film = document.querySelector<HTMLVideoElement>("[data-reader] video")!;
    expect(film.controls).toBe(true);
    expect(film.getAttribute("src")).toBe("/api/media/a1b2c3d4e5f60718");
  });
});
