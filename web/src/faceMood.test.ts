import { afterEach, describe, expect, it, vi } from "vitest";
import { celebrate, currentMood, flashForJobEnd, isSleepTime, moodFor, resetMoodForTests, shouldDoze, showsSleepLetters, showsSparks, wince } from "./faceMood";
import { caretPoint, leanToward } from "./faceFollow";

describe("sleepy hours", () => {
  it("run from 23:00 to just before 05:00", () => {
    expect([22, 23, 0, 2, 4, 5, 14].map(isSleepTime)).toEqual([false, true, true, true, true, false, false]);
  });
  it("doze only after a minute without a touch or a key", () => {
    expect(shouldDoze(23, 61_000)).toBe(true);
    expect(shouldDoze(23, 20_000)).toBe(false);
    expect(shouldDoze(14, 3_600_000)).toBe(false);
  });
});

describe("a face's mood", () => {
  it("shows on an alive face only while it is idle, a flash before sleep", () => {
    expect(moodFor("idle", true, "happy", true)).toBe("happy");
    expect(moodFor("idle", true, null, true)).toBe("sleepy");
    expect(moodFor("idle", true, null, false)).toBe("none");
    expect(moodFor("thinking", true, "oops", false)).toBe("none");
    expect(moodFor("listening", true, null, true)).toBe("none");
    expect(moodFor("idle", false, "happy", true)).toBe("none");  // a job's small face
  });
  it("comes from how a job ended: done smiles, failed winces, stopped shows nothing", () => {
    expect(flashForJobEnd("done")).toBe("happy");
    expect(flashForJobEnd("failed")).toBe("oops");
    expect(flashForJobEnd("stopped")).toBeNull();
    expect(flashForJobEnd(undefined)).toBeNull();
  });
  it("draws the z of a doze from 64 px and the sparks from 100 px", () => {
    expect([showsSleepLetters(150), showsSleepLetters(64), showsSleepLetters(44)]).toEqual([true, true, false]);
    expect([showsSparks(150), showsSparks(100), showsSparks(64)]).toEqual([true, true, false]);
  });
});

describe("the mood store", () => {
  afterEach(() => { vi.useRealTimers(); resetMoodForTests(); });
  it("smiles for 2.6 s after a job finished well, then rests", () => {
    vi.useFakeTimers();
    celebrate();
    expect(currentMood("idle", true)).toBe("happy");
    expect(currentMood("thinking", true)).toBe("none");
    vi.advanceTimersByTime(2500);
    expect(currentMood("idle", true)).toBe("happy");
    vi.advanceTimersByTime(200);
    expect(currentMood("idle", true)).toBe("none");
  });
  it("a wince replaces a smile and lasts its own 2.6 s", () => {
    vi.useFakeTimers();
    celebrate();
    vi.advanceTimersByTime(2000);
    wince();
    vi.advanceTimersByTime(2000);
    expect(currentMood("idle", true)).toBe("oops");
    vi.advanceTimersByTime(700);
    expect(currentMood("idle", true)).toBe("none");
  });
});

describe("the eyes follow", () => {
  it("lean up to 8 units toward a point, less when it is near", () => {
    expect(leanToward({ x: 200, y: 300 }, { x: 400, y: 300 })).toEqual({ x: 8, y: 0 });
    const near = leanToward({ x: 200, y: 300 }, { x: 200, y: 220 });
    expect(near.x).toBeCloseTo(0);
    expect(near.y).toBeCloseTo(-4);
    expect(leanToward({ x: 200, y: 300 }, { x: 200, y: 300 })).toEqual({ x: 0, y: 0 });
  });
  it("look at the caret: along its line, never past the field's end", () => {
    const field = { left: 20, top: 700, width: 300, height: 40 };
    expect(caretPoint(field, "Hi")).toEqual({ x: 47, y: 720 });
    expect(caretPoint(field, "one\nlonger line")).toEqual({ x: 114.5, y: 720 });
    expect(caretPoint(field, "x".repeat(200))).toEqual({ x: 312, y: 720 });
  });
});
