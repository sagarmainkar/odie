// calendar: a day at a glance, as hermes-genui draws it (blocks/calendar), in Odie's soft card: the date on the left
// (weekday, the day as a big number, month), the next event with "Ask about it" and the day's events as a row of pills
// in the middle, and the week on the right, drawn like Today's week strip (the day in ink, a dot on busy days). On a
// narrow board the week takes a row of its own under the rest.
// An event with details has an ⓘ after its name and opens them on a tap anywhere on it (an event does nothing else on
// a tap; the ⓘ is the keyboard way in). The open details take one full-width row at the foot of the card, with a
// notch pointing up at the event's ⓘ.
import { useContext } from "react";
import { Icon } from "../components/Icon";
import { userLocale } from "../locale";
import { ChatActions } from "./ChatActions";
import { ItemPeek, StripPeeks } from "./ItemPeek";
import type { CalendarDay, CalendarEvent } from "./parse";
import { useDetails } from "./useDetails";

/** A YYYY-MM-DD day as a local date: "2026-12-19" → 19 Dec 2026, 00:00 here. */
function dayOf(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

/** When a day is, from now: "Today", "Tomorrow", a weekday within the week, else "Sat 21 Nov".
 *  now Thu 17 Dec: "2026-12-17" → "Today";  "2026-12-18" → "Tomorrow";  "2026-12-19" → "Saturday";  "2027-01-02" → "Sat 2 Jan" */
export function relativeDay(iso: string, now: Date): string {
  const day = dayOf(iso);
  if (sameDay(day, now)) return "Today";
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(day, tomorrow)) return "Tomorrow";
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = (day.getTime() - midnight.getTime()) / 86_400_000;
  if (days > 0 && days < 7) return day.toLocaleDateString("en-GB", { weekday: "long" });
  const weekday = day.toLocaleDateString("en-GB", { weekday: "short" });
  const month = day.toLocaleDateString("en-GB", { month: "short" });
  return `${weekday} ${day.getDate()} ${month}`;
}

/** The event to show first: on today, the first that hasn't ended; on another day, the first.
 *  today at 11:00, [09:00–10:00 Walk, 12:00 Lunch] → Lunch;  another day → Walk */
export function nextEvent(events: CalendarEvent[], iso: string, now: Date): CalendarEvent | undefined {
  if (!sameDay(dayOf(iso), now)) return events[0];
  const hm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return events.find((e) => (e.end ?? e.start) > hm) ?? events.at(-1);
}

/** "09:00–10:00" or "09:00". */
function span(e: CalendarEvent): string {
  if (e.end) return `${e.start}–${e.end}`;
  return e.start;
}

export function Calendar({ date, title, events, week, ask }: {
  date: string; title?: string; events: CalendarEvent[]; week: CalendarDay[]; ask?: string;
}) {
  const { fill } = useContext(ChatActions);
  const now = new Date();
  const day = dayOf(date);
  const next = nextEvent(events, date, now);
  const locale = userLocale();
  return (
    <div className="@container my-2" data-block="calendar">
      <div className="cal-card surface rounded-card px-4 py-3 grid grid-cols-1 @md:grid-cols-[auto_minmax(0,1fr)] @2xl:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3">
        <StripPeeks has={events.some((e) => e.info?.length)}>
          {/* The date: a column beside the rest on a wide card, a line over it on a narrow one. */}
          <div className="flex @md:flex-col items-baseline @md:items-center gap-x-2 min-w-[72px] pb-2 @md:pb-0 @md:pr-4 border-b @md:border-b-0 @md:border-r border-line">
            <span className="text-display-lg leading-none font-extrabold tracking-[-0.04em] tabular-nums @md:order-2">{day.getDate()}</span>
            <span className="text-caption font-bold uppercase tracking-[.04em] text-ink-2 @md:order-1">{day.toLocaleDateString(locale, { weekday: "long" })}</span>
            <span className="text-caption text-muted whitespace-nowrap @md:order-3">{day.toLocaleDateString(locale, { month: "long", year: "numeric" })}</span>
          </div>
          <div className="flex flex-col gap-2 min-w-0">
            <div className="flex items-center gap-x-2.5 gap-y-1.5 flex-wrap min-w-0">
              {title && <span className="cal-title text-small font-bold text-ink-2">{title}</span>}
              {next && (
                <span className="inline-flex items-baseline gap-2 min-w-0 max-w-full">
                  <span className="text-caption font-bold text-ember-text whitespace-nowrap">{relativeDay(date, now)}</span>
                  <span className="text-body font-bold tabular-nums whitespace-nowrap">{span(next)}</span>
                  <span className="text-ui font-semibold truncate min-w-0">{next.title}</span>
                </span>
              )}
              {ask && (
                <button type="button" onClick={() => fill(ask)} className="cal-ask ml-auto pill pill-solid h-8 px-3 text-small shadow-none">
                  <Icon name="spark" size={12} /> Ask about it
                </button>
              )}
            </div>
            {events.length > 0 && (
              <div className="cal-events flex gap-1.5 overflow-x-auto no-scrollbar pr-7 pb-0.5">
                {events.map((e, i) => <Event key={i} event={e} />)}
              </div>
            )}
            {events.length === 0 && <div className="text-small text-muted">Nothing planned</div>}
          </div>
          {week.length > 0 && <Week week={week} date={date} />}
        </StripPeeks>
      </div>
    </div>
  );
}

/** One event as a pill: its start and its name; with details, an ⓘ after the name and a tap anywhere opens them. */
function Event({ event: e }: { event: CalendarEvent }) {
  let meta = span(e);
  if (e.place) meta = `${span(e)} · ${e.place}`;
  const details = useDetails({ info: e.info, infoTitle: e.infoTitle, title: e.title, meta });
  const pill = "shrink-0 inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-caption leading-5 whitespace-nowrap";
  const words = (
    <>
      <b className="font-bold text-ink-2 tabular-nums">{e.start}</b>
      <span className="font-medium">{e.title}</span>
    </>
  );
  if (!details.has) return <span className={pill} title={e.place}>{words}</span>;
  return (
    <>
      <span className={`${pill} cursor-pointer pr-0.5 cal-event-open`} title={e.place} onClick={details.open}>
        {words}{details.mark}
      </span>
      <ItemPeek peek={details.peek} />
    </>
  );
}

/** The week, as Today draws it: each day's letter and number, the board's day in ink, a dot on busy days. */
function Week({ week, date }: { week: CalendarDay[]; date: string }) {
  return (
    <ul className="cal-week col-span-full @2xl:col-span-1 grid grid-cols-7 @2xl:grid-cols-[repeat(7,34px)] gap-0.5 p-1 m-0 list-none rounded-tile bg-well" aria-label="This week">
      {week.map((d) => {
        const wd = dayOf(d.date);
        const picked = d.date === date;
        const busy = d.count > 0;
        let tone = "text-muted";
        if (picked) tone = "bg-solid text-on-solid";
        let dot = "";
        if (busy) dot = picked ? "bg-[#ffd36b]" : "bg-brand";
        const label = `${wd.toLocaleDateString("en-GB", { weekday: "long", day: "numeric" })}: ${d.count} events`;
        return (
          <li key={d.date} aria-label={label} className={`flex flex-col items-center gap-0.5 py-1 rounded-inner text-tiny font-semibold ${tone}`}>
            <span>{wd.toLocaleDateString("en-GB", { weekday: "narrow" })}</span>
            <b className="text-ui font-semibold tabular-nums">{wd.getDate()}</b>
            <i className={`size-1 rounded-full ${dot}`} />
          </li>
        );
      })}
    </ul>
  );
}
