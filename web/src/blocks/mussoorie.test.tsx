// @vitest-environment jsdom
// The Mussoorie board (testdata/mussoorie-board.json), the acceptance board for blocks parity with hermes-genui: it
// reads with nothing dropped, the chat draws its fence (nothing left as code), and every part of it is on the page.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import sample from "../../../evals/sample/sample-chat.json";
import { Blocks } from "./Blocks";
import { ChatActions } from "./ChatActions";
import { scoreChatReply } from "./eval/chatScore";
import { readBlocks } from "./parse";
import board from "./testdata/mussoorie-board.json";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fence = board.reply.slice(board.reply.indexOf("[\n"), board.reply.lastIndexOf("\n```"));

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = "";
});

describe("the Mussoorie board", () => {
  it("reads with nothing dropped", () => {
    const { blocks, dropped } = readBlocks(fence, true)!;
    expect(dropped).toEqual([]);
    expect(blocks.map((b) => b.type)).toEqual([
      "upnext", "calendar", "tabs", "table", "chart", "section", "section", "section", "section", "actions", "source"]);
  });

  it("is drawn by the chat whole: one fence, read, nothing left as code", () => {
    const score = scoreChatReply(board.reply);
    expect(score).toMatchObject({ fences: 1, parsed: true, dropped: [], not_drawn: [] });
    for (const kind of ["upnext", "calendar", "tabs", "timeline", "table", "chart", "section", "list", "actions", "source"]) {
      expect(score.kinds).toContain(kind);
    }
  });

  it("keeps every photo a checked Wikimedia Commons URL", () => {
    const urls = fence.match(/https:\/\/[^"]+\.(jpe?g|JPG)/g) ?? [];
    expect(urls.length).toBeGreaterThan(20);
    for (const url of urls) expect(url).toMatch(/^https:\/\/(upload|thumb)\.wikimedia\.org\/wikipedia\/commons\//);
  });

  it("draws every part: 7 sights, 8 events, 3 day tabs, 9 columns, 4 hotels, 3 buttons, and the ⓘ of the items in sight", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(
      <ChatActions.Provider value={{ send: () => {}, fill: () => {}, busy: false }}>
        <Blocks blocks={readBlocks(fence, true)!.blocks} />
      </ChatActions.Provider>,
    ));
    cleanup = () => act(() => root.unmount());
    expect(host.querySelectorAll("[data-block=upnext] .kind-card")).toHaveLength(7);
    expect(host.querySelectorAll(".cal-events > span")).toHaveLength(8);
    expect(Array.from(host.querySelectorAll("[role=tab]")).map((t) => t.textContent)).toEqual(["Day 1", "Day 2", "Day 3"]);
    expect(host.querySelectorAll("table thead th")).toHaveLength(9);
    expect(host.querySelectorAll("table tbody tr")).toHaveLength(4);
    expect(host.textContent).toContain("Daily cost");
    expect(host.textContent).toContain("Plan day 2");
    // The ⓘ: 2 sights, 2 events, day 1's 3 stops (the tab shown), and the open hotel's 2 rooms.
    expect(host.querySelectorAll("[data-info-mark]")).toHaveLength(9);
  });

  it("is turn 13 of the sample chat, scored as the chat draws it", () => {
    const turn = sample.turns.find((t) => t.n === 13)!;
    expect(turn.user).toBe(board.user);
    expect(turn.reply).toBe(board.reply);
    expect(turn.score).toEqual(scoreChatReply(board.reply));
  });
});
