// Pulse follows the day, quietly (Crisp only; sky.ts has the pure parts). Three pieces, all fed by useSkyNow
// (useSkyNow.ts):
//   <SkyTint>     the faint tint over Pulse's header that fades into the page
//   <SkyWeather>  the temperature with a small icon and the words, at the right of the greeting
//   <SunLine>     one thin line under the greeting: the horizon, the day's curve and the sun on it now
import { useId, useRef, type CSSProperties, type ReactNode } from "react";
import { userLocale } from "../locale";
import {
  arcPath, arcPoint, clockHours, hoursOf, SUNRISE_AT, SUNSET_AT, skyIcon, solarHour, sunIsUp, timeLabel,
  tintAt, type Arc, type Sky, type SkyKind,
} from "../sky";
import { Icon } from "./Icon";
import { useWidth } from "./useWidth";

/** Where the sun is on the solar clock now: the real clock stretched by today's sunrise and sunset when the sky is
 *  known, else the phone's clock as it is. */
function solarNow(sky: Sky, now: Date): number {
  if (!sky.known) return solarHour(clockHours(now));
  return solarHour(clockHours(now), hoursOf(sky.sunrise), hoursOf(sky.sunset));
}

/** The tint over Pulse's header (sky.css .pulse-sky): the day's colour at this solar hour, greyed on a grey day. Off
 *  (Glass, Newspaper), the header is as it was. */
export function SkyTint({ on, sky, now, children }: { on: boolean; sky: Sky; now: Date; children: ReactNode }) {
  if (!on) return <>{children}</>;
  let kind: SkyKind | undefined;
  if (sky.known) kind = sky.kind;
  const tint = tintAt(solarNow(sky, now), kind);
  return <div className="pulse-sky" style={{ "--sky-tint": tint } as CSSProperties}>{children}</div>;
}

/** The temperature in whole degrees, and under it a small icon (the sun or the moon on a clear sky) with the words. */
export function SkyWeather({ sky, now }: { sky: Sky; now: Date }) {
  if (!sky.known) return null;
  const up = sunIsUp(solarNow(sky, now));
  return (
    <div className="pulse-wx" aria-label={`${sky.temp} degrees, ${sky.words}`}>
      <b aria-hidden="true">{sky.temp}°</b>
      <span aria-hidden="true"><Icon name={skyIcon(sky.kind, up)} size={16} />{sky.words}</span>
    </div>
  );
}

const ARC_HEIGHT = 90;
const HORIZON = 56;
const SWING = 34;
const LABEL_GAP = 9;  // px between a label and where the line meets the horizon
const LABEL_DROP = 16;  // px from the horizon down to the labels' baseline

/** The sun line: a hairline horizon, the day's curve (solid above the horizon, dotted below), the sun where it is now
 *  (a filled dot with a halo of the tint by day, a hollow ring by night), and sunrise and sunset under the horizon. */
export function SunLine({ sky, now }: { sky: Sky; now: Date }) {
  if (!sky.known) return null;
  return <SunArc sunriseAt={sky.sunrise} sunsetAt={sky.sunset} solar={solarNow(sky, now)} />;
}

/** The line itself, drawn at the width it is given (measured, so the curve and the labels keep their size on any
 *  screen). */
function SunArc({ sunriseAt, sunsetAt, solar }: { sunriseAt: string; sunsetAt: string; solar: number }) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const clipId = useId();
  const arc: Arc = { width, horizon: HORIZON, swing: SWING };
  const path = arcPath(arc);
  const sun = arcPoint(solar, arc);
  const up = sunIsUp(solar);
  const sunriseX = arcPoint(SUNRISE_AT, arc).x;
  const sunsetX = arcPoint(SUNSET_AT, arc).x;
  const sunrise = timeLabel(sunriseAt, userLocale());
  const sunset = timeLabel(sunsetAt, userLocale());
  return (
    <div ref={box} className="pulse-sunline">
      <svg width={width} height={ARC_HEIGHT} viewBox={`0 0 ${width} ${ARC_HEIGHT}`} data-up={up}
        role="img" aria-label={`Sunrise ${sunrise}, sunset ${sunset}`}>
        <defs><clipPath id={clipId}><rect x={-10} y={-10} width={width + 20} height={HORIZON + 10} /></clipPath></defs>
        <path className="sun-night" d={path} />
        <path className="sun-day" d={path} clipPath={`url(#${clipId})`} />
        <line className="sun-horizon" x1={0} y1={HORIZON} x2={width} y2={HORIZON} />
        <text x={sunriseX + LABEL_GAP} y={HORIZON + LABEL_DROP}>{sunrise}</text>
        <text x={sunsetX - LABEL_GAP} y={HORIZON + LABEL_DROP} textAnchor="end">{sunset}</text>
        {up && <circle className="sun-halo" cx={sun.x} cy={sun.y} r={13} />}
        <circle className="sun-dot" cx={sun.x} cy={sun.y} r={5.5} />
      </svg>
    </div>
  );
}
