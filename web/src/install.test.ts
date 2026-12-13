import { describe, expect, it } from "vitest";
import { isPhone, shouldNudge, sitsUnderSystemBlur } from "./install";

describe("install nudge", () => {
  it("shows only in a phone's browser, until dismissed", () => {
    expect(shouldNudge({ standalone: false, phone: true, dismissed: false })).toBe(true);
    expect(shouldNudge({ standalone: true, phone: true, dismissed: false })).toBe(false);  // already the home-screen app
    expect(shouldNudge({ standalone: false, phone: false, dismissed: false })).toBe(false);  // a laptop's browser is fine
    expect(shouldNudge({ standalone: false, phone: true, dismissed: true })).toBe(false);
  });

  it("moves the chat's top bar down only in the Home Screen app on an iPhone", () => {
    const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15";
    const android = "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Mobile";
    expect(sitsUnderSystemBlur({ standalone: true, ua: iphone })).toBe(true);
    expect(sitsUnderSystemBlur({ standalone: false, ua: iphone })).toBe(false);  // Safari draws no such blur
    expect(sitsUnderSystemBlur({ standalone: true, ua: android })).toBe(false);
  });

  it("knows a phone from its user agent", () => {
    expect(isPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")).toBe(true);
    expect(isPhone("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36")).toBe(true);
    expect(isPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15")).toBe(false);
  });
});
