import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Need } from "../needs";
import { lineMove, loopNumbers, PulseFolds } from "./PulseFolds";

const line = (n: number, title: string, main = "Tell me more", note = ""): Need => ({
  ref: `loop:${n}`, title, why: "", icon: "bell", badge: "", ask: `Tell me about loop #${n}`, note,
  main: { label: main, action: "chat", value: "x" }, other: { label: "Paid", action: "loop_done", value: n } });
const notice: Need = { ...line(0, "Fewer cards for share votes"), ref: "learn:1",
  main: { label: "Undo", action: "learn_undo", value: 1 }, other: { label: "OK", action: "dismiss", value: "learn:1" } };
const draw = (known: Need[], notYet: Need[], open = false) => renderToStaticMarkup(
  <PulseFolds known={known} notYet={notYet} open={open} onAct={() => {}} onAsk={() => {}} onClear={async () => []} onUndo={() => {}} />);

describe("Pulse's folds", () => {
  it("draws nothing when nothing is in them", () => {
    expect(draw([], [])).toBe("");
  });
  it("is one line each until opened: the count and the first names", () => {
    const html = draw([line(1, "Acme ballot"), line(2, "Globex ballot")], [line(3, "Water bill", "Tell me more", "Due 4 Dec. Shows on 27 Nov")]);
    expect(html).toContain("Good to know");
    expect(html).toContain("· 2");
    expect(html).toContain("Acme ballot, Globex ballot");
    expect(html).toContain("Not yet");
    expect(html).not.toContain("Shows on 27 Nov");
    expect(html).not.toContain("Clear all");
  });
  it("opened: a clear on each and one for all; what waits says when it comes, and can be settled early", () => {
    const html = draw([line(1, "Acme ballot"), line(2, "Learn to pack", "Teach")], [line(3, "Water bill", "Tell me more", "Due 4 Dec. Shows on 27 Nov")], true);
    expect(html).toContain('aria-label="Clear: Acme ballot"');
    expect(html).toContain("Clear all");
    expect(html).toContain(">Teach</button>");
    expect(html).toContain("Due 4 Dec. Shows on 27 Nov");
    expect(html).toContain(">Paid</button>");
  });
  it("keeps the move of a line only when a tap on the line isn't that already", () => {
    expect(lineMove(line(1, "a"))).toBeNull();
    expect(lineMove(line(1, "a", "Teach"))?.label).toBe("Teach");
    expect(lineMove(notice)?.label).toBe("Undo");
  });
  it("clears loops by number, never a notice", () => {
    expect(loopNumbers([line(4, "a"), notice])).toEqual([4]);
  });
});
