import { describe, expect, it } from "vitest";
import { countLine, foldsUp, runsByKind, shotsJoinSteps } from "./folds";

describe("folding a run of one kind", () => {
  it("folds three or more, shows one or two as they are", () => {
    expect(foldsUp(8)).toBe(true);
    expect(foldsUp(3)).toBe(true);
    expect(foldsUp(2)).toBe(false);
    expect(foldsUp(1)).toBe(false);
  });
  it("groups by kind in the order each kind first came, keeping every item", () => {
    const made = [{ k: "screenshot", n: 1 }, { k: "file", n: 2 }, { k: "screenshot", n: 3 }, { k: "screenshot", n: 4 }];
    const runs = runsByKind(made, (m) => m.k);
    expect(runs.map((r) => r.kind)).toEqual(["screenshot", "file"]);
    expect(runs[0].items.map((m) => m.n)).toEqual([1, 3, 4]);
    expect(runs.flatMap((r) => r.items)).toHaveLength(made.length);
  });
  it("says the count with the kind, plural past one", () => {
    expect(countLine("screenshot", 8)).toBe("8 screenshots");
    expect(countLine("screenshot", 1)).toBe("1 screenshot");
    expect(countLine("", 3)).toBe("3 files");
  });
});

describe("screenshots joining the steps line", () => {
  it("joins a finished reply's steps when there are enough to fold", () => {
    expect(shotsJoinSteps(26, 8, false)).toBe(true);
    expect(shotsJoinSteps(26, 2, false)).toBe(false);
    expect(shotsJoinSteps(0, 8, false)).toBe(false);
    expect(shotsJoinSteps(26, 8, true)).toBe(false);
  });
});
