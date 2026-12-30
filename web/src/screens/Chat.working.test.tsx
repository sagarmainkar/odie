// @vitest-environment jsdom
// The work that goes on while nobody streams it: after a reload, a trip away or a cut line the chat shows the glow and
// the three dots until the server says it is done; and the start and end sounds go with what was sent from here.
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

const asked = { role: "user", text: "Plan my trip", tools: [], ts: Date.now() / 1000 + 1, session_id: SESSION };
const reply = { role: "odie", text: "Here is the plan.", tools: [], ts: Date.now() / 1000 + 2, session_id: SESSION };

const glow = () => document.querySelector("#glow")?.textContent;
const dots = () => document.querySelectorAll(".typing-dots").length;
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const live = (event: object) => act(async () => { streams.forEach((s) => s.onmessage?.({ data: JSON.stringify(event) })); await vi.advanceTimersByTimeAsync(0); });
const answering = (on: boolean) => live({ type: "answering", session_id: SESSION, on });

function has(working: boolean, ...items: object[]) { history = { items, total: items.length, start: 0, working }; }

async function open(chatShown = true) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<ThreadsProvider shortcutOn={false}><Chat orb="idle" setOrb={() => {}} chatShown={chatShown} /></ThreadsProvider>));
  await wait(50);
  unmount = () => act(() => root.unmount());
}

async function send(text: string) {
  const field = document.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { field.closest("form")!.requestSubmit(); });
  await wait(0);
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
    if (url === "/api/chat") return new Response(new ReadableStream({ start(c) { answer = c; } }), { headers: { "content-type": "text/event-stream" } });
    return new Response("{}", { status: 404 });
  }));
});
afterEach(() => { unmount?.(); unmount = null; document.body.innerHTML = ""; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("work that goes on without this page", () => {
  it("shows the glow and the dots after a reload, until the server says it is done", async () => {
    has(true, asked);
    await open();
    expect([glow(), dots()]).toEqual(["full", 1]);
    has(false, asked, reply);
    await answering(false);
    await wait(1000);
    expect([glow(), dots()]).toEqual(["off", 0]);
    expect(document.body.textContent).toContain("Here is the plan.");
    expect(endSound).not.toHaveBeenCalled();  // it was not sent from this page
  });
  it("finds out by asking when the live stream missed the end", async () => {
    has(true, asked);
    await open();
    await wait(9000);
    expect(glow()).toBe("full");
    has(false, asked, reply);
    await wait(6000);
    expect(glow()).toBe("off");
    expect(document.body.textContent).toContain("Here is the plan.");
  });
  it("is fainter while another screen is up, and goes for a chat that is not on show", async () => {
    has(true, asked);
    await open(false);
    expect(glow()).toBe("faint");
    has(false, asked, reply);
    await answering(false);
    await live({ type: "answering", session_id: "chat-2001-01-01", on: true });
    await wait(1000);
    expect(glow()).toBe("off");
  });
});

describe("what was sent from here", () => {
  it("sounds once at the start and once at the end", async () => {
    await open();
    await send("Plan my trip");
    expect(startSound).toHaveBeenCalledTimes(1);
    expect(glow()).toBe("full");
    await answering(true);
    await hear({ type: "text", text: "Here is the plan." });
    expect(endSound).not.toHaveBeenCalled();
    await answering(false);
    await hear({ type: "done", text: "Here is the plan." });
    await act(async () => { answer!.close(); });
    await wait(1000);
    expect([startSound.mock.calls.length, endSound.mock.calls.length, glow()]).toEqual([1, 1, "off"]);
  });
  it("keeps the glow when the line is cut, past five minutes, then rings", async () => {
    await open();
    await send("Plan my trip");
    has(true, asked);
    await cut();
    await wait(400_000);
    expect(glow()).toBe("full");
    expect(document.body.textContent).not.toContain("Lost the connection");
    has(false, asked, reply);
    await answering(false);
    await wait(8000);
    expect([glow(), dots(), endSound.mock.calls.length]).toEqual(["off", 0, 1]);
  });
  it("does not ring for an answer that was finished while he was away", async () => {
    await open();
    await send("Plan my trip");
    await cut();
    has(false, asked, reply);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await wait(8000);
    expect(glow()).toBe("off");
    expect(endSound).not.toHaveBeenCalled();
  });
  it("does not ring after Stop", async () => {
    await open();
    await send("Plan my trip");
    await act(async () => { document.querySelector<HTMLButtonElement>('button[aria-label="Stop"]')!.click(); });
    await hear({ type: "done", text: "" });
    await act(async () => { answer!.close(); });
    await wait(500);
    expect(endSound).not.toHaveBeenCalled();
  });
});
