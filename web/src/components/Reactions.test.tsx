// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { afterPick, MORE, nothingToShow, QUICK, saveReaction } from "../reactions";
import { emojiCameBack, replyArrived } from "../reply";
import { foldTurns, type HistoryItem } from "../turns";
import { ReactionBar, ReactionChip } from "./Reactions";
import { YourMessage } from "./YourMessage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function draw(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(node));
  return { host, done: () => act(() => root.unmount()) };
}
const labels = (host: HTMLElement) => [...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
const press = (host: HTMLElement, label: string) => act(async () => { [...host.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label)!.click(); });

afterEach(() => vi.unstubAllGlobals());

describe("picking an emoji", () => {
  it("shows five and a plus, which opens the rest", async () => {
    const picked = vi.fn();
    const { host, done } = await draw(<ReactionBar onPick={picked} />);
    expect(labels(host)).toEqual([...QUICK, "More emoji"]);
    await press(host, "More emoji");
    expect(labels(host)).toEqual([...QUICK, ...MORE]);
    await press(host, "⏰");
    expect(picked).toHaveBeenCalledWith("⏰");
    done();
  });

  it("offers no emoji twice", () => expect(new Set([...QUICK, ...MORE]).size).toBe(QUICK.length + MORE.length));

  it("puts, changes and takes back", () => {
    expect(afterPick(undefined, "👍")).toBe("👍");
    expect(afterPick("👍", "❤️")).toBe("❤️");
    expect(afterPick("👍", "👍")).toBe("");
  });

  it("saves it under the reply's name and says whether Odie should read it", async () => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ emoji: "👍", asks: true })));
    vi.stubGlobal("fetch", fetched);
    expect(await saveReaction({ key: "k1", sid: "chat-2026-10-11" }, "👍")).toBe(true);
    expect(JSON.parse(String(fetched.mock.calls[0][1].body))).toEqual({ session_id: "chat-2026-10-11", message_key: "k1", emoji: "👍" });
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await expect(saveReaction({ key: "k1", sid: "chat-2026-10-11" }, "👍")).rejects.toThrow("404");
  });
});

describe("an emoji on a message", () => {
  it("is a button only when it is yours to take back", async () => {
    const back = vi.fn();
    const mine = await draw(<ReactionChip emoji="👍" from="You" onTakeBack={back} />);
    await press(mine.host, "Take back 👍");
    expect(back).toHaveBeenCalledOnce();
    mine.done();
    const odies = await draw(<YourMessage text="Thank you!" reaction="❤️" name="Odie" />);
    expect(odies.host.querySelector('[aria-label="Odie reacted ❤️"]')?.textContent).toBe("❤️");
    expect(labels(odies.host)).toEqual(["Copy message"]);
    odies.done();
    const beside = await draw(<ReactionChip emoji="🙌" from="Odie" face={<i>face</i>} />);
    const chip = beside.host.querySelector(".reaction-chip")!;
    expect([chip.getAttribute("aria-label"), chip.textContent]).toEqual(["Odie reacted 🙌", "face🙌"]);
    expect(labels(beside.host)).toEqual([]);
    beside.done();
  });
});

describe("a turn that ends with only an emoji", () => {
  it("has nothing to draw, unless it did something", () => {
    expect(nothingToShow({ text: "", tools: [] })).toBe(true);
    expect(nothingToShow({ text: "Done.", tools: [] })).toBe(false);
    expect(nothingToShow({ text: "", tools: [{}] })).toBe(false);
    expect(nothingToShow({ text: "", tools: [], error: "HTTP 500" })).toBe(false);
  });

  it("counts as answered after a dropped connection", () => {
    expect(replyArrived([{ role: "user", ts: 10, text: "Thanks", reaction: "❤️" }], 9)).toBe(true);
    expect(replyArrived([{ role: "user", ts: 10, text: "Thanks" }], 9)).toBe(false);
    expect(emojiCameBack([{ key: "k1", back: "🙌" }, {}], "k1")).toBe(true);
    expect(emojiCameBack([{ key: "k1" }, { key: "k2", back: "🙌" }], "k1")).toBe(false);
  });
});

it("a folded turn keeps the emoji of the line that names it", () => {
  const line = (text: string, more: Partial<HistoryItem>): HistoryItem => ({ role: "odie", inv: "A", text, tools: [], ...more });
  const [one] = foldTurns([line("Sure.", { key: "k1" }), line("Removed.", { key: "k2", reaction: "👍", back: "🙌" })]);
  expect([one.key, one.reaction, one.back]).toEqual(["k2", "👍", "🙌"]);
});
