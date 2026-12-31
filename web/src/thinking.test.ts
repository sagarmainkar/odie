import { afterEach, describe, expect, it, vi } from "vitest";
import { LEVELS, chipShows, chipText, levelOf, loadThinking, saveThinking, thinkingAfter } from "./thinking";

afterEach(() => vi.unstubAllGlobals());

function answering(body: unknown) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("the chat's effort from Odie", () => {
  it("asks for today's chat, or a thread by its id", async () => {
    const fetch = answering({ session_id: "chat-2026-10-28", level: "xhigh", on: true });
    expect(await loadThinking()).toEqual({ session_id: "chat-2026-10-28", level: "xhigh" });
    expect(fetch.mock.calls[0][0]).toBe("/api/chat/thinking");
    await loadThinking("chat-2026-10-20-2");
    expect(fetch.mock.calls[1][0]).toBe("/api/chat/thinking?session_id=chat-2026-10-20-2");
  });

  it("reads an older server's switch: on is Medium, off is Low", async () => {
    answering({ session_id: "chat-2026-10-28", on: true });
    expect((await loadThinking()).level).toBe("medium");
    answering({ session_id: "chat-2026-10-28", on: false });
    expect((await loadThinking()).level).toBe("low");
  });

  it("saves a level with PUT, naming the chat", async () => {
    const fetch = answering({ session_id: "chat-2026-10-28", level: "none", on: false });
    expect(await saveThinking("none", "chat-2026-10-28")).toEqual({ session_id: "chat-2026-10-28", level: "none" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/chat/thinking");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ session_id: "chat-2026-10-28", level: "none" });
  });

  it("fails loudly to the caller only (the chat keeps what it showed)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    await expect(saveThinking("high")).rejects.toThrow("HTTP 500");
  });
});

describe("the chip's words", () => {
  it("shows for every level but Low, naming it", () => {
    expect(LEVELS.filter(chipShows)).toEqual(["none", "medium", "high", "xhigh", "max"]);
    expect(chipText("high")).toBe("Effort: High");
    expect(chipText("xhigh")).toBe("Effort: Extra high");
    expect(chipText("none")).toBe("Effort: None");
  });

  it("reads a level from what Odie said", () => {
    expect(levelOf({ level: "max" })).toBe("max");
    expect(levelOf({ level: "ultra", on: true })).toBe("medium");
    expect(levelOf({})).toBe("low");
  });
});

describe("a live change", () => {
  const shown = { session_id: "chat-2026-10-28", level: "low" as const };

  it("applies to the chat on screen", () => {
    expect(thinkingAfter(shown, { type: "thinking", session_id: "chat-2026-10-28", level: "high", on: true })).toEqual({ session_id: "chat-2026-10-28", level: "high" });
    expect(thinkingAfter(shown, { type: "thinking", session_id: "chat-2026-10-28", on: true })).toEqual({ session_id: "chat-2026-10-28", level: "medium" });
  });

  it("leaves it alone for another chat, another kind of event, or before the chat is known", () => {
    expect(thinkingAfter(shown, { type: "thinking", session_id: "chat-2026-10-27", level: "high" })).toBe(shown);
    expect(thinkingAfter(shown, { type: "message", session_id: "chat-2026-10-28" })).toBe(shown);
    expect(thinkingAfter(null, { type: "thinking", session_id: "chat-2026-10-28", level: "high" })).toBeNull();
  });
});

describe("a chat turn", () => {
  it("doesn't send the effort: Odie uses the chat's own", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response("data: {\"type\": \"done\", \"text\": \"ok\"}\n\n", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const { streamChat } = await import("./sse");
    for await (const _ of streamChat("hi", [], "chat-2026-10-28")) { /* read it all */ }
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ text: "hi", images: [], reacts: true, session_id: "chat-2026-10-28" });
  });

  it("says when a tap sent the words for him (a button's or a card's), so they never count as his typing", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response("data: {\"type\": \"done\", \"text\": \"ok\"}\n\n", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const { streamChat } = await import("./sse");
    for await (const _ of streamChat("Open the email from Asha", [], undefined, undefined, "tap")) { /* read it all */ }
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual({ text: "Open the email from Asha", images: [], reacts: true, via: "tap" });
  });
});
