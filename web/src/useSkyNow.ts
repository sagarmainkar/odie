// The sky over Pulse and the clock, kept current (sky.ts, components/PulseSky.tsx).
import { useEffect, useRef, useState } from "react";
import { getJSON } from "./api";
import { skyIsStale, type Sky } from "./sky";

const NOT_KNOWN: Sky = { known: false };
const MINUTE_MS = 60 * 1000;

/** The sky from the server and the clock, kept current while `on` (Crisp's Pulse): one timer moves the clock each
 *  minute; coming back to the foreground reads the clock at once and asks the server again when its answer is 30
 *  minutes old. Off (Glass, Newspaper), nothing is asked and no timer runs. */
export function useSkyNow(on: boolean): { sky: Sky; now: Date } {
  const [sky, setSky] = useState<Sky>(NOT_KNOWN);
  const [now, setNow] = useState(() => new Date());
  const fetchedAt = useRef(0);
  useEffect(() => {
    if (!on) return;
    const ask = () => {
      fetchedAt.current = Date.now();
      getJSON<Sky>("/api/sky").then(setSky).catch(() => setSky(NOT_KNOWN));
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      setNow(new Date());
      if (skyIsStale(fetchedAt.current, Date.now())) ask();
    };
    ask();
    const timer = setInterval(() => setNow(new Date()), MINUTE_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [on]);
  return { sky, now };
}
