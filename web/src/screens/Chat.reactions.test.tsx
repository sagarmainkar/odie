// @vitest-environment jsdom
// His emoji on a reply always gets a sign: Odie's emoji beside it, or words; also after a cut line or a reload.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThreadsProvider } from "../threadsState";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const { startSound, endSound } = vi.hoisted(() => ({ startSound: vi.fn(), endSound: vi.fn() }));
vi.mock("../workSound", () => ({ startSound, endSound }));
// The glow without its fade, which needs a real browser's clock.
vi.mock("../components/EdgeGlow", () => ({ EdgeGlow: ({ strength }: { strength: string }) => <i id="glow">{strength}</i> }));
import { Chat } from "./Chat";

const day = new Date().toLocaleDateString("en-CA");
const SESSION = `chat-${day}`;
let streams: { onmessage?: (m: { data: string }) => void; onopen?: () => void }[] = [];
let history = { items: [] as object[], total: 0, start: 0, working: false };
let answer: ReadableStreamDefaultController<Uint8Array> | null = null;
let unmount: (() => void) | null = null;

const news = { key: "k1", sid: SESSION, role: "odie", text: "Your train is confirmed.", tools: [], ts: Date.now() / 1000 - 60 };

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

function has(working: boolean, ...items: object[]) { history = { items, total: items.length, start: 0, working }; }

async function open(chatShown = true) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<ThreadsProvider shortcutOn={false}><Chat orb="idle" setOrb={() => {}} chatShown={chatShown} /></ThreadsProvider>));
  await wait(50);
  unmount = () => act(() => root.unmount());
}

const hear = (event: object) => act(async () => { answer!.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`)); await vi.advanceTimersByTimeAsync(0); });
const cut = () => act(async () => { answer!.error(new Error("gone")); await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  document.documentElement.dataset.style = "crisp";
  streams = [];
  answer = null;
  has(false);
  startSound.mockClear();
  endSound.mockClear();
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("EventSource", class { constructor() { streams.push(this as never); } close() {} });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.startsWith("/api/history")) return Response.json(history);
    if (url.startsWith("/api/approvals")) return Response.json([]);
    if (url === "/api/reactions") return Response.json({ emoji: "👍", asks: true });
    if (url === "/api/chat") return new Response(new ReadableStream({ start(c) { answer = c; } }), { headers: { "content-type": "text/event-stream" } });
    return new Response("{}", { status: 404 });
  }));
});
afterEach(() => { unmount?.(); unmount = null; document.body.innerHTML = ""; vi.useRealTimers(); vi.unstubAllGlobals(); });


// By label, looked up by hand: jsdom's selectors don't find an emoji in an attribute.
const labelled = (label: string) => [...document.querySelectorAll<HTMLElement>("[aria-label]")].find((x) => x.getAttribute("aria-label") === label);
const press = (label: string) => act(async () => { labelled(label)!.click(); await vi.advanceTimersByTimeAsync(0); });
const mine = () => labelled("Take back 👍")?.textContent;
const odies = () => labelled("Odie reacted 🙌")?.textContent;
const replies = () => document.querySelectorAll("[data-bubble]").length;
async function react() { await press("React"); await press("👍"); }

describe("his emoji on a reply", () => {
  it("gets Odie's beside it, and no message", async () => {
    has(false, news);
    await open();
    await react();
    expect([mine(), odies(), answer]).toEqual(["👍", undefined, null]);  // three seconds in which he can take it back
    await wait(3100);
    await hear({ type: "text", text: "", session_id: SESSION });
    await hear({ type: "react", emoji: "🙌", key: "k1", session_id: SESSION });
    await hear({ type: "done", text: "" });
    await act(async () => { answer!.close(); });
    await wait(100);
    expect([mine(), odies(), replies()]).toEqual(["👍", "🙌", 1]);
    expect([startSound.mock.calls.length, endSound.mock.calls.length]).toEqual([0, 0]);
    await press("Take back 👍");
    expect([mine(), odies()]).toEqual([undefined, undefined]);
  });
  it("shows Odie's after the line was cut, as when he leaves the app", async () => {
    has(false, news);
    await open();
    await react();
    await wait(3100);
    await cut();
    await wait(3500);
    expect(odies()).toBeUndefined();
    has(false, { ...news, reaction: "👍", back: "🙌" });
    await wait(3500);
    expect([mine(), odies(), replies()]).toEqual(["👍", "🙌", 1]);
  });
  it("is still there after a reload", async () => {
    has(false, { ...news, reaction: "👍", back: "🙌" });
    await open();
    expect([mine(), odies()]).toEqual(["👍", "🙌"]);
  });
});
