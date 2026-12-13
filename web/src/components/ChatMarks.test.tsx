// @vitest-environment jsdom
// The chats' marks (marks.ts) in Crisp's lists and on an open chat's band; Glass lists stay plain.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { todayISO } from "../api";
import { ChatBand } from "./ChatBand";
import { ThreadsSheet } from "./ThreadsSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.(); unmount = null; document.body.innerHTML = "";
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.style;
  localStorage.clear();
});

const thread = (id: string, title: string) => ({ id, title, renamed: false, date: todayISO(), messages: 4, started: 0, updated: 0, pinned: false, snippet: null });

async function openSheet() {
  const threads = [thread("chat-2026-12-13-2", "Weekend in Coorg"), thread("chat-2026-12-13-3", "What is a black hole?")];
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ threads }), { status: 200 })));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<ThreadsSheet open current={null} pickThread={null} onClose={() => {}} onOpen={() => {}} />));
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
  unmount = () => act(() => root.unmount());
}

describe("the chats' marks", () => {
  it("gives each chat in Crisp's phone list its mark on a grey tile", async () => {
    document.documentElement.dataset.style = "crisp";
    await openSheet();
    const marks = [...document.querySelectorAll(".chat-mark svg")].map((svg) => svg.getAttribute("class"));
    expect(marks).toHaveLength(2);
    expect(marks[0]).toContain("lucide-plane");
    expect(marks[1]).toContain("lucide-message-circle");
  });
  it("leaves Glass's list plain", async () => {
    await openSheet();
    expect(document.body.textContent).toContain("Weekend in Coorg");
    expect(document.querySelectorAll(".chat-mark")).toHaveLength(0);
  });
  it("puts the title and the mark on the band, with the chat's own pattern", () => {
    const html = renderToStaticMarkup(<ChatBand id="chat-2026-12-13-3" title="Electricity bill" />);
    expect(html).toContain("Electricity bill");
    expect(html).toContain("lucide-credit-card");
    expect(html).toMatch(/data-pattern="(arcs|diagonals|waves)"/);
  });
});
