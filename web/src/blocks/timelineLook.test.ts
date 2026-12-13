import { describe, expect, it } from "vitest";
import { dayChip, hasTimeColumn } from "./timelineLook";

describe("a timeline day's chip", () => {
  it("lifts the day's name into the chip and sets the rest beside it", () => {
    expect(dayChip("Day 1 · Fri 21 May")).toEqual({ chip: "Day 1", beside: "Fri 21 May" });
    expect(dayChip("Saturday: the valley · hikes")).toEqual({ chip: "Saturday", beside: "the valley · hikes" });
    expect(dayChip("Day 2 - hikes")).toEqual({ chip: "Day 2", beside: "hikes" });
  });
  it("keeps a short label whole in the chip", () => {
    expect(dayChip("Monday")).toEqual({ chip: "Monday", beside: "" });
  });
  it("sets a label too long for a chip as plain words, and an empty one as nothing", () => {
    expect(dayChip("Arrival and settling into the cabin")).toEqual({ chip: "", beside: "Arrival and settling into the cabin" });
    expect(dayChip("")).toEqual({ chip: "", beside: "" });
  });
  it("doesn't split a hyphenated word", () => {
    expect(dayChip("Check-in day")).toEqual({ chip: "Check-in day", beside: "" });
  });
});

describe("a timeline's time column", () => {
  it("is there when any stop has a time, gone when none has", () => {
    expect(hasTimeColumn([{ items: [{ title: "Pack" }] }, { items: [{ time: "09:00", title: "Leave" }] }])).toBe(true);
    expect(hasTimeColumn([{ items: [{ title: "Pack" }, { title: "Leave" }] }])).toBe(false);
  });
});
