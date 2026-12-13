import { describe, expect, it } from "vitest";
import { isDrawnFence, replyRuns } from "./replyRuns";

const board = '```odie-blocks\n[{"type":"divider"}]\n```';
const chart = '```odie-chart\n{"type":"bar","x":["a","b"],"series":[{"name":"n","data":[1,2]}]}\n```';

describe("replyRuns", () => {
  it("cuts words, a board, then more words into three runs", () => {
    const text = `Two days works.\n\n${board}\n\nShall I book?`;
    const runs = replyRuns(text);
    expect(runs.map((r) => r.kind)).toEqual(["prose", "drawn", "prose"]);
    expect(runs[0].text.trim()).toBe("Two days works.");
    expect(runs[1].text.trim()).toBe(board);
    expect(runs[2].text.trim()).toBe("Shall I book?");
  });

  it("keeps each piece's place in the whole reply", () => {
    const text = `Hi.\n\n${board}\n\nThen.\n\n${chart}`;
    for (const run of replyRuns(text)) expect(text.slice(run.start, run.start + run.text.length)).toBe(run.text);
    expect(replyRuns(text)[1].start).toBe(text.indexOf("```odie-blocks"));
  });

  it("gives two drawn pieces in a row a run each, with no empty words between", () => {
    expect(replyRuns(`${board}\n\n${chart}`).map((r) => r.kind)).toEqual(["drawn", "drawn"]);
  });

  it("leaves code with the words around it", () => {
    expect(replyRuns("Run this:\n\n```sh\nls\n```\n\nDone.").map((r) => r.kind)).toEqual(["prose"]);
  });

  it("leaves an indented fence (inside a list) with the words", () => {
    expect(replyRuns(`- one\n  ${board.replace(/\n/g, "\n  ")}`).map((r) => r.kind)).toEqual(["prose"]);
  });

  it("draws a fence still streaming in as its own piece", () => {
    const runs = replyRuns('Here:\n\n```odie-chart\n{"type":"bar"');
    expect(runs.map((r) => r.kind)).toEqual(["prose", "drawn"]);
    expect(runs[1].whole).toBe(false);
    expect(replyRuns(chart)[0].whole).toBe(true);
  });

  it("gives nothing for an empty reply, and one run for plain words", () => {
    expect(replyRuns("")).toEqual([]);
    expect(replyRuns("Just words.")).toEqual([{ kind: "prose", text: "Just words.", start: 0, whole: true }]);
  });
});

describe("isDrawnFence", () => {
  it("follows the chat's own rule for fences", () => {
    expect(isDrawnFence("odie-blocks", '[{"type":"divider"}]')).toBe(true);
    expect(isDrawnFence("mermaid", "flowchart TD\n A-->B")).toBe(true);
    expect(isDrawnFence("python", "print(1)")).toBe(false);
    expect(isDrawnFence("json", '{"a": 1}')).toBe(false);
  });
});
