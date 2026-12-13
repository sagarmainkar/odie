import { describe, expect, it } from "vitest";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import type { Element, Root } from "hast";
import { cutsIn, freshPieces, rehypeFresh } from "./freshWords";

describe("the pieces of a streaming reply still fading", () => {
  it("adds the new tail and drops pieces older than 120ms", () => {
    expect(freshPieces([], 0, 40, 1000)).toEqual([{ at: 0, t: 1000 }]);
    expect(freshPieces([{ at: 0, t: 1000 }], 40, 80, 1050)).toEqual([{ at: 0, t: 1000 }, { at: 40, t: 1050 }]);
    expect(freshPieces([{ at: 0, t: 1000 }, { at: 40, t: 1050 }], 80, 90, 1130)).toEqual([{ at: 40, t: 1050 }, { at: 80, t: 1130 }]);
    expect(freshPieces([{ at: 0, t: 1000 }], 40, 40, 1300)).toEqual([]);
  });
});

describe("where a text node is cut", () => {
  const pieces = [{ at: 40, t: 0 }, { at: 130, t: 10 }];
  it("finds the pieces inside it", () => {
    expect(cutsIn(100, 160, pieces).map((c) => c.cut)).toEqual([0, 30]);
    expect(cutsIn(0, 30, pieces)).toEqual([]);
    expect(cutsIn(100, 160, [{ at: 170, t: 0 }])).toEqual([]);
  });
});

function hastOf(markdown: string, plugin: ReturnType<typeof rehypeFresh>): Root {
  const tree = unified().use(remarkParse).use(remarkRehype).runSync(unified().use(remarkParse).parse(markdown)) as Root;
  plugin()(tree);
  return tree;
}

describe("wrapping only the newest words", () => {
  it("wraps the tail of a paragraph and leaves the old words plain", () => {
    const text = "Two days works for the trip";
    const tree = hastOf(text, rehypeFresh([{ at: 15, t: 900 }], 0, 1000));
    const p = tree.children[0] as Element;
    expect(p.children[0]).toMatchObject({ type: "text", value: "Two days works " });
    expect(p.children[1]).toMatchObject({ type: "element", tagName: "span", properties: { className: ["fresh"], style: "animation-delay:-100ms" } });
    expect(((p.children[1] as Element).children[0] as { value: string }).value).toBe("for the trip");
  });
  it("never touches code", () => {
    const tree = hastOf("```\nlet a = 1\n```", rehypeFresh([{ at: 0, t: 0 }], 0, 10));
    expect(JSON.stringify(tree)).not.toContain("fresh");
  });
});
