import { useEffect, useState } from "react";
import { getJSON } from "./api";

/** What this install can do (mail, calendar, google, money, vault...), from /api/capabilities. null: not known yet, or
 *  the server didn't say; the app then shows everything, as it always did. */
export type Caps = ReadonlySet<string> | null;

let cached: Promise<Caps> | null = null;
const ANSWER_MS = 10_000;  // a call with no answer by then counts as lost: a phone that slept can leave one hanging
const SHARED_MS = 1000;
let country = "";  // the computer's region (from the same answer): which market a new chat suggests

/** One call for the whole page. An answer is kept; a lost one only for a moment, so the screens that ask together share
 *  one call and the next round tries again. */
export function fetchCaps(refresh = false): Promise<Caps> {
  if (cached && !refresh) return cached;
  const answer = getJSON<{ caps: string[]; country?: string }>("/api/capabilities")
    .then((r) => { country = r.country ?? ""; return new Set(r.caps) as Caps; }).catch(() => null);
  const tooLate = new Promise<Caps>((done) => { setTimeout(() => done(null), ANSWER_MS); });
  const asked = Promise.race([answer, tooLate]).then((caps) => {
    if (caps === null) setTimeout(() => { if (cached === asked) cached = null; }, SHARED_MS);
    return caps;
  });
  cached = asked;
  return asked;
}

/** How long to wait before asking again after so many lost answers: 0 → 2 s, 1 → 4 s, 2 → 8 s … never over a minute. */
export function askAgainAfter(lost: number): number {
  return Math.min(2000 * 2 ** lost, 60_000);
}

export function userCountry(): string {
  return country;
}

export function has(caps: Caps, cap: string): boolean {
  return caps === null || caps.has(cap);
}

/** Whether the server said yes to it. For what must stay hidden while the list isn't known (the held-back Speak).
 *    null, "talk" → false;  ["local_talk"], "talk" → false;  ["talk"], "talk" → true */
export function granted(caps: Caps, cap: string): boolean {
  return caps !== null && caps.has(cap);
}

/** Items that name what they need, kept only when the install has it. */
export function shown<T extends { needs?: string }>(items: T[], caps: Caps): T[] {
  return items.filter((i) => !i.needs || has(caps, i.needs));
}

/** The Money tab without a money ledger is Today. */
export function tabFor<T extends string>(tab: T, caps: Caps): T | "today" {
  return tab === "money" && !has(caps, "money") ? "today" : tab;
}

export function useCaps(): Caps {
  const [caps, setCaps] = useState<Caps>(null);
  useEffect(() => {
    let wanted = true;  // until the list is here, or the screen is gone
    let lost = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const answer = await fetchCaps();
      if (!wanted) return;
      if (answer === null) {
        clearTimeout(timer);
        timer = setTimeout(ask, askAgainAfter(lost));
        lost += 1;
        return;
      }
      stop();
      setCaps(answer);
    };
    const onReturn = () => { if (document.visibilityState === "visible") void ask(); };
    const stop = () => {
      wanted = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onReturn);
    };
    document.addEventListener("visibilitychange", onReturn);
    void ask();
    return stop;
  }, []);
  // No live stream of its own: each EventSource holds one of the browser's six connections to this host, and what's
  // there (the add-ons' files) doesn't change while the app is open.
  return caps;
}
