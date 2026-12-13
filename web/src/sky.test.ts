import { describe, expect, it } from "vitest";
import { arcPath, arcPoint, clockHours, hoursOf, isOvercast, mixHex, skyIcon, skyIsStale, solarHour, sunIsUp, timeLabel, tintAt } from "./sky";

describe("solarHour", () => {
  it("puts the real sunrise on 6.3 and the real sunset on 18.3, in straight lines between", () => {
    expect(solarHour(7, 7, 17)).toBeCloseTo(6.3);
    expect(solarHour(12, 7, 17)).toBeCloseTo(12.3);
    expect(solarHour(17, 7, 17)).toBeCloseTo(18.3);
    expect(solarHour(3.5, 7, 17)).toBeCloseTo(3.15);
    expect(solarHour(20.5, 7, 17)).toBeCloseTo(21.15);
    expect(solarHour(0, 7, 17)).toBe(0);
    expect(solarHour(24, 7, 17)).toBeCloseTo(24);
  });
  it("uses the clock as it is without a sky", () => {
    expect(solarHour(14.5)).toBe(14.5);
    expect(solarHour(14.5, 18, 6)).toBe(14.5);  // a sunset before sunrise can't be stretched
  });
});

describe("hoursOf and clockHours", () => {
  it("read a time as hours", () => {
    expect(hoursOf("06:42")).toBeCloseTo(6.7);
    expect(hoursOf("18:15")).toBe(18.25);
    expect(hoursOf("00:00")).toBe(0);
    expect(clockHours(new Date(2026, 11, 13, 14, 30))).toBe(14.5);
  });
});

describe("the tint", () => {
  it("mixes two colours", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(mixHex("#4A5587", "#8A93A0", 0)).toBe("#4a5587");
  });
  it("sits on a stop at its hour and halfway between two stops halfway", () => {
    expect(tintAt(12)).toBe("#7faee0");
    expect(tintAt(10)).toBe(mixHex("#9DB9DC", "#7FAEE0", 0.5));
    expect(tintAt(6.3)).toBe("#d39a7e");
    expect(tintAt(0)).toBe("#4a5587");
    expect(tintAt(24)).toBe("#4a5587");
  });
  it("leans 75% toward grey on a grey day, and not on a clear one", () => {
    expect(tintAt(12, "rain")).toBe(mixHex("#7FAEE0", "#8A93A0", 0.75));
    expect(tintAt(12, "clear")).toBe("#7faee0");
    expect(isOvercast("cloud")).toBe(true);
    expect(isOvercast("storm")).toBe(true);
    expect(isOvercast(undefined)).toBe(false);
  });
});

describe("the sun line", () => {
  const arc = { width: 346, horizon: 56, swing: 34 };
  it("peaks at 12.3, meets the horizon at sunrise and sunset, and bottoms out past midnight", () => {
    const noon = arcPoint(12.3, arc);
    expect(noon.x).toBeCloseTo(177.3, 1);
    expect(noon.y).toBeCloseTo(22);
    expect(arcPoint(6.3, arc).y).toBeCloseTo(56);
    expect(arcPoint(18.3, arc).y).toBeCloseTo(56);
    expect(arcPoint(0.3, arc).y).toBeCloseTo(90);
  });
  it("draws the whole day, a point every quarter hour", () => {
    const path = arcPath(arc);
    expect(path.startsWith("M0.0 ")).toBe(true);
    expect(path.match(/L/g)).toHaveLength(96);
  });
  it("says when the sun is up", () => {
    expect(sunIsUp(12)).toBe(true);
    expect(sunIsUp(6.3)).toBe(true);
    expect(sunIsUp(18.3)).toBe(false);
    expect(sunIsUp(2)).toBe(false);
  });
});

describe("skyIcon", () => {
  it("is the sun or the moon on a clear sky, else the sky's own", () => {
    expect(skyIcon("clear", true)).toBe("sun");
    expect(skyIcon("clear", false)).toBe("moon");
    expect(skyIcon("rain", true)).toBe("rain");
    expect(skyIcon("cloud", false)).toBe("cloud");
  });
});

describe("skyIsStale", () => {
  it("asks again after 30 minutes", () => {
    const now = 10_000_000;
    expect(skyIsStale(now - 10 * 60_000, now)).toBe(false);
    expect(skyIsStale(now - 30 * 60_000, now)).toBe(true);
    expect(skyIsStale(0, now)).toBe(true);
  });
});

describe("timeLabel", () => {
  it("says a time in the owner's format", () => {
    expect(timeLabel("06:42", "en-US")).toBe("6:42 AM");
    expect(timeLabel("18:05", "en-GB")).toBe("18:05");
    expect(timeLabel("18:05", "en-US")).toBe("6:05 PM");
  });
});
