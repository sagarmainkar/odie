// Odie's face as a character (components/Orb.tsx, face.css): it smiles when a background job finishes well, winces
// when a reply or a job fails, and dozes late at night when nobody has touched the app for a minute. One small store
// for the whole app; a face reads it with useSyncExternalStore, and only an "alive" face that is idle reacts.
import { useSyncExternalStore } from "react";
import type { OrbState } from "./components/Orb";

/** A passing look after something happened: "happy" (a job finished well) or "oops" (something failed). */
export type Flash = "happy" | "oops";
/** What an alive face shows on top of its state: nothing extra, a passing flash, or asleep. */
export type Mood = "none" | Flash | "sleepy";

export const FLASH_MS = 2600;           // how long a smile or a wince stays
export const DOZE_AFTER_MS = 60_000;    // a minute without a touch or a key, at night
const DOZE_CHECK_MS = 15_000;           // how often a quiet night is looked at again

/** Whether this hour of the local clock is a sleepy one: from 23:00 to just before 05:00.
 *    23 -> true;  2 -> true;  4 -> true;  5 -> false;  14 -> false;  22 -> false */
export function isSleepTime(hour: number): boolean {
  return hour >= 23 || hour < 5;
}

/** Whether the face dozes off now: a sleepy hour and at least a minute since the last touch or key.
 *    hour 23, quiet 61 s -> true;  hour 23, quiet 20 s -> false;  hour 14, quiet an hour -> false */
export function shouldDoze(hour: number, quietMs: number): boolean {
  return isSleepTime(hour) && quietMs >= DOZE_AFTER_MS;
}

/** The mood a face shows, from its state, whether it is one of the alive faces, a passing flash and whether the app
 *  dozes. Only an alive face that is idle has a mood: the other states keep their own eyes and mouth. A flash wins
 *  over sleep (a job that ends at night still gets its smile, then the face dozes again).
 *    alive, idle, flash "happy", asleep      -> "happy"
 *    alive, idle, no flash, asleep           -> "sleepy"
 *    alive, thinking, flash "oops"           -> "none" (it is busy rolling its eyes)
 *    not alive (a job's small face), idle, asleep -> "none" */
export function moodFor(state: OrbState, alive: boolean, flash: Flash | null, asleep: boolean): Mood {
  if (!alive || state !== "idle") return "none";
  if (flash) return flash;
  if (asleep) return "sleepy";
  return "none";
}

/** Whether a job's end is worth a face: a job that finished well smiles, one that failed winces; one stopped by hand,
 *  or an event that is no ending at all, shows nothing.
 *    "done" -> "happy";  "failed" -> "oops";  "stopped" -> null;  undefined -> null */
export function flashForJobEnd(ended: string | undefined): Flash | null {
  if (ended === "done") return "happy";
  if (ended === "failed") return "oops";
  return null;
}

/** Whether a face is big enough for the little "z" letters of a doze: 64 px or more.  150 -> true;  44 -> false */
export function showsSleepLetters(size: number): boolean {
  return size >= 64;
}

/** Whether a face is big enough for the sparks of a finished job: 100 px or more.  150 -> true;  44 -> false */
export function showsSparks(size: number): boolean {
  return size >= 100;
}

// ── the store ──

let flash: Flash | null = null;
let flashTimer: ReturnType<typeof setTimeout> | null = null;
let asleep = false;
let lastActivity = Date.now();
let dozeTimer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function tell() {
  listeners.forEach((listener) => listener());
}

function show(next: Flash) {
  flash = next;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flash = null; flashTimer = null; tell(); }, FLASH_MS);
  tell();
}

/** A background job finished well: idle faces smile for 2.6 s. */
export function celebrate(): void {
  show("happy");
}

/** A reply or a job failed: idle faces wince for 2.6 s. */
export function wince(): void {
  show("oops");
}

/** A touch or a key: the clock for dozing starts again, and a dozing face wakes at once. */
export function noteActivity(): void {
  lastActivity = Date.now();
  if (!asleep) return;
  asleep = false;
  tell();
}

function checkDoze() {
  const next = shouldDoze(new Date().getHours(), Date.now() - lastActivity);
  if (next === asleep) return;
  asleep = next;
  tell();
}

// The listeners for touches and keys, and the slow clock that checks for a quiet night, run only while a face listens.
function start() {
  window.addEventListener("pointerdown", noteActivity, { passive: true, capture: true });
  window.addEventListener("keydown", noteActivity, { passive: true, capture: true });
  dozeTimer = setInterval(checkDoze, DOZE_CHECK_MS);
  checkDoze();
}

function stop() {
  window.removeEventListener("pointerdown", noteActivity, { capture: true });
  window.removeEventListener("keydown", noteActivity, { capture: true });
  if (dozeTimer) clearInterval(dozeTimer);
  dozeTimer = null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) stop();
  };
}

function noSubscription(_listener: () => void): () => void {
  return () => {};
}

/** The mood a face with this state shows right now, from the store. */
export function currentMood(state: OrbState, alive: boolean): Mood {
  return moodFor(state, alive, flash, asleep);
}

/** The mood this face shows now. A face that isn't alive never subscribes; an alive one re-renders only when its own
 *  mood changes (a busy face's mood stays "none" whatever happens). */
export function useMood(state: OrbState, alive: boolean): Mood {
  const read = () => currentMood(state, alive);
  const readOnServer = (): Mood => "none";
  let listen = noSubscription;
  if (alive) listen = subscribe;
  return useSyncExternalStore(listen, read, readOnServer);
}

/** For tests: back to a fresh, awake face with no flash. */
export function resetMoodForTests(): void {
  flash = null;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = null;
  asleep = false;
  lastActivity = Date.now();
}
