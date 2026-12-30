// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A stand-in for the browser's player that counts what is started on it. */
class FakePlayer {
  static made: FakePlayer[] = [];
  static wakes = true;
  state = "suspended";
  started: string[] = [];
  sampleRate = 8000;
  currentTime = 0;
  destination = {};
  constructor() { FakePlayer.made.push(this); }
  resume() {
    if (!FakePlayer.wakes) return new Promise<void>(() => {});
    this.state = "running";
    return Promise.resolve();
  }
  close() { this.state = "closed"; return Promise.resolve(); }
  private part(kind: string) {
    const level = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
    const part = { connect: (next: unknown) => next, start: () => { this.started.push(kind); }, stop() {}, gain: level(), frequency: level(), Q: level() };
    return part;
  }
  createBuffer(_: number, n: number) { return { getChannelData: () => new Float32Array(n) }; }
  createBufferSource() { return this.part("air"); }
  createOscillator() { return this.part("bell"); }
  createBiquadFilter() { return this.part("filter"); }
  createGain() { return this.part("gain"); }
}

let sounds: typeof import("./workSound");
const heard = () => FakePlayer.made.flatMap((p) => p.started);
const settled = () => vi.advanceTimersByTimeAsync(0);

function screen(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FakePlayer.made = [];
  FakePlayer.wakes = true;
  vi.stubGlobal("AudioContext", FakePlayer);
  localStorage.clear();
  sounds = await import("./workSound");
});
afterEach(() => { screen("visible"); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the start and end sounds", () => {
  it("plays the air, then the bell on the same player, and closes it afterwards", async () => {
    sounds.startSound();
    await settled();
    expect(heard()).toEqual(["air"]);
    await vi.advanceTimersByTimeAsync(60_000);  // a long piece of work: the player waits for the bell
    sounds.endSound();
    expect(heard()).toEqual(["air", "bell", "bell"]);  // the note and its overtone
    expect(FakePlayer.made).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakePlayer.made[0].state).toBe("closed");
  });
  it("keeps the player for a message sent just after the bell", async () => {
    sounds.endSound();
    await vi.advanceTimersByTimeAsync(500);
    sounds.startSound();
    await vi.advanceTimersByTimeAsync(3000);
    expect(FakePlayer.made[0].state).toBe("running");
  });
  it("is silent when switched off, remembers it, and plays both when switched on again", async () => {
    sounds.switchSounds(false);
    sounds.startSound();
    sounds.endSound();
    await settled();
    expect(sounds.soundsOn()).toBe(false);
    expect(heard()).toEqual([]);
    sounds.switchSounds(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sounds.soundsOn()).toBe(true);
    expect(heard()).toEqual(["air", "bell", "bell"]);
  });
  it("stays quiet where the browser will not play, and gives the player up when the app leaves the screen", async () => {
    FakePlayer.wakes = false;
    sounds.startSound();
    await settled();
    expect(heard()).toEqual([]);
    screen("hidden");
    expect(FakePlayer.made[0].state).toBe("closed");
  });
  it("never throws without a player at all", () => {
    vi.stubGlobal("AudioContext", undefined);
    expect(() => { sounds.startSound(); sounds.endSound(); }).not.toThrow();
  });
});
