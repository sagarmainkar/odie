import { describe, expect, it } from "vitest";
import { chatGlow, styleHasGlow, talkBreath, talkGlow, turnRate } from "./glow";

describe("the glow around the screen", () => {
  it("in the chat: full while Odie works, faint on another screen, off while Talk has its own", () => {
    expect(chatGlow(true, true, false)).toBe("full");
    expect(chatGlow(true, false, false)).toBe("faint");
    expect(chatGlow(true, false, true)).toBe("off");
    expect(chatGlow(true, true, true)).toBe("off");
    expect(chatGlow(false, true, false)).toBe("off");
  });
  it("in Talk: full thinking and speaking, faint listening, off connecting, muted or failed", () => {
    expect(talkGlow("thinking", false)).toBe("full");
    expect(talkGlow("speaking", false)).toBe("full");
    expect(talkGlow("listening", false)).toBe("faint");
    expect(talkGlow("you", false)).toBe("faint");
    expect(talkGlow("connecting", false)).toBe("off");
    expect(talkGlow("error", false)).toBe("off");
    expect(talkGlow("speaking", true)).toBe("off");
  });
  it("breathes only while Odie speaks: with the voice when there is a level, else a pulse", () => {
    expect(talkBreath("speaking", true)).toBe("voice");
    expect(talkBreath("speaking", false)).toBe("pulse");
    expect(talkBreath("thinking", true)).toBe("none");
  });
  it("is drawn in Crisp and Glass, never in Newspaper", () => {
    expect([styleHasGlow("crisp"), styleHasGlow("glass"), styleHasGlow("paper")]).toEqual([true, true, false]);
  });
  it("turns at half speed when faint", () => {
    expect(turnRate("full")).toBe(1);
    expect(turnRate("faint")).toBe(0.5);
  });
});
