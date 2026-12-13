// Pulse follows the day, quietly (Crisp only): a faint tint at the top of Pulse that moves from dawn to night, and,
// when the sky over the saved location is known (GET /api/sky), one thin line with the sun on it. The pure parts live
// here: the "solar hour" (the clock stretched so sunrise lands on 6.3 and sunset on 18.3), the tint for a solar hour,
// and the sun line's points. components/PulseSky.tsx draws them.
import type { IconName } from "./icons";

/** What the server says about the sky (odie/sky.py). Times are the place's own wall clock, "HH:MM". */
export type Sky =
  | { known: false }
  | { known: true; sunrise: string; sunset: string; temp: number; words: string; kind: SkyKind; day?: boolean };
export type SkyKind = "clear" | "cloud" | "fog" | "rain" | "snow" | "storm";

/** Where sunrise and sunset sit on the solar clock: the tint's dawn and dusk stops are drawn there. */
export const SUNRISE_AT = 6.3;
export const SUNSET_AT = 18.3;

/** The tint through the day: (solar hour, colour), mixed in a straight line between neighbours. */
export const TINT_STOPS: [number, string][] = [
  [0, "#4A5587"], [5, "#56609A"], [6.3, "#D39A7E"], [8, "#9DB9DC"], [12, "#7FAEE0"], [16, "#9DB6D8"],
  [18.3, "#D89B7C"], [19.6, "#6E6C9C"], [21, "#4A5587"], [24, "#4A5587"],
];
/** The grey a cloudy, foggy, wet, snowy or stormy day leans the tint toward. */
export const OVERCAST = "#8A93A0";
const OVERCAST_SHARE = 0.75;

/** How long an answer from the server is good for before Pulse asks again (the server keeps it as long). */
export const SKY_KEEP_MS = 30 * 60 * 1000;

/** "HH:MM" as hours. "06:42" -> 6.7; "18:15" -> 18.25; "00:00" -> 0. */
export function hoursOf(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return h + m / 60;
}

/** A Date's clock time as hours. 14:30 -> 14.5; 06:06 -> 6.1. */
export function clockHours(at: Date): number {
  return at.getHours() + at.getMinutes() / 60;
}

/** The clock stretched onto the solar day, in straight lines between midnight, sunrise, sunset and midnight, so the
 *  real sunrise lands on 6.3 and the real sunset on 18.3. Without a sunrise and sunset the clock is used as it is.
 *    sunrise 07:00, sunset 17:00: 07:00 -> 6.3; 12:00 -> 12.3; 17:00 -> 18.3; 03:30 -> 3.15; 20:30 -> 21.15
 *    no sky: 14:30 -> 14.5 */
export function solarHour(clock: number, sunrise?: number, sunset?: number): number {
  if (sunrise === undefined || sunset === undefined || !(sunrise < sunset)) return clock;
  if (clock <= sunrise) return (clock / sunrise) * SUNRISE_AT;
  if (clock <= sunset) return SUNRISE_AT + ((clock - sunrise) / (sunset - sunrise)) * (SUNSET_AT - SUNRISE_AT);
  return SUNSET_AT + ((clock - sunset) / (24 - sunset)) * (24 - SUNSET_AT);
}

function rgbOf(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** Two "#RRGGBB" colours mixed: `share` 0 gives the first, 1 the second.
 *  ("#000000", "#FFFFFF", 0.5) -> "#808080"; ("#4A5587", "#8A93A0", 0) -> "#4a5587". */
export function mixHex(from: string, to: string, share: number): string {
  const a = rgbOf(from);
  const b = rgbOf(to);
  const mixed = a.map((v, i) => Math.round(v + (b[i] - v) * share));
  return "#" + mixed.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Whether the sky is grey enough that the tint leans toward OVERCAST: cloud, fog, rain, snow or storm. A clear sky
 *  and no sky at all keep the day's own colour. "rain" -> true; "cloud" -> true; "clear" -> false; undefined -> false. */
export function isOvercast(kind?: SkyKind): boolean {
  return kind !== undefined && kind !== "clear";
}

/** The tint for a solar hour: the two stops around it mixed in a straight line, then 75% toward OVERCAST on a grey day.
 *    12 -> "#7faee0" (the noon stop); 10 -> halfway from 8's "#9DB9DC" to 12's "#7FAEE0" -> "#8eb4de";
 *    12 in rain -> "#879ab0" */
export function tintAt(solar: number, kind?: SkyKind): string {
  let i = 0;
  while (i < TINT_STOPS.length - 2 && solar >= TINT_STOPS[i + 1][0]) i++;
  const [fromHour, fromColour] = TINT_STOPS[i];
  const [toHour, toColour] = TINT_STOPS[i + 1];
  const share = Math.min(1, Math.max(0, (solar - fromHour) / (toHour - fromHour)));
  const tint = mixHex(fromColour, toColour, share);
  if (isOvercast(kind)) return mixHex(tint, OVERCAST, OVERCAST_SHARE);
  return tint;
}

/** Whether the sun is up at a solar hour: between sunrise (6.3) and sunset (18.3). 12 -> true; 6.3 -> true; 18.3 ->
 *  false; 2 -> false. */
export function sunIsUp(solar: number): boolean {
  return solar >= SUNRISE_AT && solar < SUNSET_AT;
}

/** The sun line's shape: `width` px wide, the horizon `horizon` px down, the curve swinging `swing` px above and
 *  below it. */
export type Arc = { width: number; horizon: number; swing: number };

/** Where the sun sits on the line at a solar hour: x runs midnight to midnight across the width; y is a cosine that
 *  crosses the horizon at 6.3 and 18.3 and peaks at 12.3.
 *    width 346, horizon 56, swing 34: 12.3 -> (177.3, 22) at the top; 6.3 -> (90.8, 56) on the horizon;
 *    0.3 -> (4.3, 90) at the bottom */
export function arcPoint(solar: number, arc: Arc): { x: number; y: number } {
  const x = (solar / 24) * arc.width;
  const y = arc.horizon - arc.swing * Math.cos((2 * Math.PI * (solar - 12.3)) / 24);
  return { x, y };
}

/** The whole day's curve as an SVG path, a point every quarter hour. */
export function arcPath(arc: Arc): string {
  const parts: string[] = [];
  for (let h = 0; h <= 24; h += 0.25) {
    const { x, y } = arcPoint(h, arc);
    parts.push(`${h === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return parts.join("");
}

/** The small icon beside the words: the sun or the moon on a clear sky (by whether the sun is up), else the sky's own.
 *  ("clear", up) -> "sun"; ("clear", down) -> "moon"; ("rain", either) -> "rain"; ("cloud", down) -> "cloud". */
export function skyIcon(kind: SkyKind, up: boolean): IconName {
  if (kind === "clear") return up ? "sun" : "moon";
  return kind;
}

/** Whether an answer fetched at `fetchedAt` (ms) is old enough to ask again at `now` (ms): 30 minutes or more.
 *  Fetched 10 minutes ago -> false; 30 minutes ago -> true; never (0) -> true. */
export function skyIsStale(fetchedAt: number, now: number): boolean {
  return now - fetchedAt >= SKY_KEEP_MS;
}

/** A sunrise or sunset ("HH:MM") in the owner's own time format (his locale, as every other time in the app).
 *  ("06:42", "en-US") -> "6:42 AM"; ("18:05", "en-GB") -> "18:05"; ("18:05", "en-US") -> "6:05 PM". */
export function timeLabel(hm: string, locale: string): string {
  const [h, m] = hm.split(":").map(Number);
  const at = new Date(2000, 0, 1, h, m);
  return at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
}
