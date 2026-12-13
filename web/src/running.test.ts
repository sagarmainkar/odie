import { describe, expect, it } from "vitest";
import { backToList, stepsWorthListing, doingLine, faceMood, jobOfRow, popoverPlace, shownFaces, since, stateLine, stepRows, stillShowing, type Running } from "./running";

function job(over: Partial<Running> = {}): Running {
  return { id: "job-1", kind: "worker", title: "Tides report", state: "working", doing: "", doing_tool: "web_search",
    started_at: "2026-12-13T10:00:00Z", steps: [{ tool: "web_search" }, { tool: "run_shell" }], can_stop: true, ...over };
}
const AT = Date.parse("2026-12-13T10:04:30Z");

describe("a face's mood", () => {
  it("rolls its eyes while the job works and only breathes while it waits", () => {
    expect(faceMood({ state: "working" })).toBe("thinking");
    expect(faceMood({ state: "waiting" })).toBe("idle");
  });
});

describe("how many faces", () => {
  it("shows at most three, then a count of the rest", () => {
    expect(shownFaces([1, 2])).toEqual({ faces: [1, 2], more: 0 });
    expect(shownFaces([1, 2, 3])).toEqual({ faces: [1, 2, 3], more: 0 });
    expect(shownFaces([1, 2, 3, 4, 5])).toEqual({ faces: [1, 2, 3], more: 2 });
  });
});

describe("the popover's words", () => {
  it("says how long a job has worked, or that it waits its turn", () => {
    expect(since("2026-12-13T10:04:00Z", AT)).toBe("just now");
    expect(since("2026-12-13T08:45:00Z", AT)).toBe("1 h 19 min");
    expect(since(null, AT)).toBe("");
    expect(stateLine(job(), AT)).toBe("Working · 4 min");
    expect(stateLine(job({ state: "waiting" }), AT)).toBe("Waiting its turn");
  });

  it("says what a Worker does now in the chat's step words, and a maker in its own", () => {
    expect(doingLine(job({ doing_tool: "run_shell" }))).toBe("Running a command");
    expect(doingLine(job({ doing_tool: "" }))).toBe("Getting started");
    expect(doingLine(job({ state: "waiting", doing_tool: "" }))).toBe("Waiting its turn");
    expect(doingLine(job({ kind: "maker", doing: "Making the video", doing_tool: "" }))).toBe("Making the video");
  });

  it("lists the last steps, the newest as the current one while it works", () => {
    expect(stepRows(job())).toEqual([{ words: "Searched the web", current: false }, { words: "Running a command", current: true }]);
    expect(stepRows(job({ kind: "maker", steps: [{ words: "Writing the script" }, { words: "Making the video" }] })))
      .toEqual([{ words: "Writing the script", current: false }, { words: "Making the video", current: true }]);
    expect(stepRows(job({ state: "waiting" })).some((s) => s.current)).toBe(false);
  });
});

describe("the popover", () => {
  it("stays inside a phone's screen, under its face, or above it with no room below", () => {
    const screen = { width: 390, height: 844 };
    const size = { width: 296, height: 220 };
    expect(popoverPlace({ left: 340, top: 60, bottom: 88 }, screen, size)).toEqual({ left: 86, top: 96 });
    expect(popoverPlace({ left: 20, top: 60, bottom: 88 }, screen, size)).toEqual({ left: 12, top: 96 });
    expect(popoverPlace({ left: 20, top: 760, bottom: 788 }, screen, size)).toEqual({ left: 12, top: 532 });
  });

  it("shows something only while its job runs, or while any does for the list", () => {
    expect(stillShowing({ job: "job-1" }, [job()])).toBe(true);
    expect(stillShowing({ job: "job-1" }, [])).toBe(false);
    expect(stillShowing({ all: true }, [job()])).toBe(true);
    expect(stillShowing({ all: true }, [])).toBe(false);
    expect(stillShowing(null, [job()])).toBe(false);
  });

  it("has a way back to the list only when a job was opened from it and others still run", () => {
    const back = () => {};
    const two = [job(), job({ id: "job-2" })];
    expect(backToList({ job: "job-1", fromList: true }, two, back)).toBe(back);
    expect(backToList({ job: "job-1" }, two, back)).toBeUndefined();
    expect(backToList({ job: "job-1", fromList: true }, [job()], back)).toBeUndefined();
  });
});

describe("a Pulse row's job", () => {
  it("is the running job its Stop names; a loop's row has none", () => {
    expect(jobOfRow({ stop: "job-1" }, [job()])?.title).toBe("Tides report");
    expect(jobOfRow({ stop: "job-9" }, [job()])).toBeUndefined();
    expect(jobOfRow({}, [job()])).toBeUndefined();
  });
});

describe("the popover's step list", () => {
  it("is left out when it would only repeat what the job is doing", () => {
    expect(stepsWorthListing([{ words: "Searched the web" }, { words: "Running a command" }], "Running a command")).toBe(true);
    expect(stepsWorthListing([{ words: "Searching the web" }], "Searching the web")).toBe(false);
    expect(stepsWorthListing([], "Getting started")).toBe(false);
  });
});
