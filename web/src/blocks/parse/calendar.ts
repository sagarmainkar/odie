// calendar: one day at a glance, and calendar_add: one event to put in the reader's calendar. From hermes-genui
// (blocks/calendar.py, blocks/calendar_add.py and their web readers); blocks/Calendar.tsx and CalendarAdd.tsx draw them.
import type { ReadChild } from "./containers";
import { clean, firstList, firstText, keepFirst, num, type Trail } from "./fields";
import { capDetails, readItemInfo, type ItemInfo } from "./info";

export type CalendarEvent = { title: string; start: string; end?: string; place?: string } & ItemInfo;
export type CalendarDay = { date: string; count: number };
export type CalendarBlock = {
  type: "calendar"; date: string; title?: string; events: CalendarEvent[]; week: CalendarDay[]; ask?: string;
} & ItemInfo;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_EVENTS = 12;
const MAX_DAYS = 7;

/** A start or end as HH:MM: "9:30" → "09:30";  "2026-11-14T07:30:00" → "07:30";  "noon" → undefined. */
export function hhmm(v: unknown): string | undefined {
  const text = firstText([v], 40);
  if (!text) return undefined;
  const m = /(?:T|^)(\d{1,2}):(\d{2})/.exec(text);
  if (!m) return undefined;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

/** A day as YYYY-MM-DD, or undefined: "2026-11-14" → "2026-11-14";  "2026-11-14T09:00" → "2026-11-14";  "14 Nov" → undefined */
function dayOf(v: unknown): string | undefined {
  const text = firstText([v], 40)?.slice(0, 10);
  if (text && DAY.test(text)) return text;
  return undefined;
}

/**
 * calendar: date (also `day`) as YYYY-MM-DD; events (also `items`), up to 12, each {title (also `name`), start (also
 * `time`; "HH:MM" or an ISO time), end, place (also `location`)}, drawn in time order; week, up to 7 {date, count}
 * (a dot on days with something on); ask (the "Ask about it" button fills the composer with it); title.
 *   {type: "calendar", day: "2026-11-14", items: [{name: "Run", start: "2026-11-14T07:30:00"}, {name: "no start"}]}
 *   → {type: "calendar", date: "2026-11-14", events: [{title: "Run", start: "07:30"}], week: []}, noted events.1
 * An event may carry details (info); at most 12 do.
 * Dropped: no real date. An event without a title or a start is left out, with a note.
 */
export function readCalendar(raw: any, here: Trail, readChild: ReadChild): CalendarBlock | null {
  const date = dayOf(raw.date ?? raw.day);
  if (!date) return here.drop("calendar needs date as YYYY-MM-DD");
  const events: CalendarEvent[] = [];
  const list = firstList([raw.events, raw.items]) ?? [];
  list.forEach((e: any, i: number) => {
    const at = here.at("events").at(i);
    const title = firstText([e?.title, e?.name], 80);
    const start = hhmm(e?.start ?? e?.time);
    if (!title || !start) {
      at.drop("event needs a title and a start");
      return;
    }
    events.push(clean({
      title, start, end: hhmm(e?.end), place: firstText([e?.place, e?.location], 60), ...readItemInfo(e, at, readChild),
    }));
  });
  const week: CalendarDay[] = [];
  const days = firstList([raw.week]) ?? [];
  days.forEach((d: any) => {
    const day = dayOf(d?.date);
    if (day) week.push({ date: day, count: Math.max(0, num(d?.count) ?? 0) });
  });
  const inOrder = events.sort((a, b) => a.start.localeCompare(b.start));
  const kept = capDetails(keepFirst(inOrder, MAX_EVENTS, here, "events"), here);
  return clean({
    type: "calendar" as const, date, title: firstText([raw.title], 60), events: kept,
    week: keepFirst(week, MAX_DAYS, here, "week"), ask: firstText([raw.ask], 120),
  });
}

export type CalendarAddBlock = {
  type: "calendar_add"; title: string; start: string; end?: string; place?: string; note?: string;
};

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * Whether text is a real calendar date, or a real date and time, as the model writes them.
 *   "2027-03-12" → true;  "2027-03-12T10:00" → true;  "next Friday" → false;  "2027-02-30" → false;  "2027-03-12T25:00" → false
 */
export function isWhen(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = DATE_ONLY.exec(v) ?? DATE_TIME.exec(v);
  if (!m) return false;
  const [year, month, day, hour = 0, minute = 0] = m.slice(1).map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const sameDay = d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
  return sameDay && hour < 24 && minute < 60;
}

/** Whether the end comes before the start. ISO text sorts as written; when one has a time and the other doesn't, only
 *  their days are compared. ("2027-03-12T10:00", "2027-03-12T09:00") → true;  ("2027-03-12T10:00", "2027-03-12") → false */
function endsBefore(start: string, end: string): boolean {
  if (start.length !== end.length) return end.slice(0, 10) < start.slice(0, 10);
  return end < start;
}

/**
 * calendar_add: a card with an "Add to calendar" button that saves the event as an .ics file. Title (also `name`,
 * `summary`; up to 80), start (also `starts`, `date`) as YYYY-MM-DD or YYYY-MM-DDTHH:MM, an optional end (also `ends`),
 * place (also `location`) and note (also `description`). An end that isn't a real date or time, or comes before the
 * start, is left out with a note.
 *   {type: "calendar_add", name: "Keynote", starts: "2027-03-12T10:00", location: "Hall A"}
 *   → {type: "calendar_add", title: "Keynote", start: "2027-03-12T10:00", place: "Hall A"}
 * Dropped: no title, or a start that isn't a real date (or date and time).
 */
export function readCalendarAdd(raw: any, here: Trail): CalendarAddBlock | null {
  const title = firstText([raw.title, raw.name, raw.summary], 80);
  if (!title) return here.drop("calendar_add needs a title");
  const start = firstText([raw.start, raw.starts, raw.date], 40);
  if (!isWhen(start)) return here.drop("calendar_add start must be YYYY-MM-DD or YYYY-MM-DDTHH:MM, a real date");
  let end = firstText([raw.end, raw.ends], 40);
  if (end !== undefined && !isWhen(end)) {
    here.at("end").drop("end must be YYYY-MM-DD or YYYY-MM-DDTHH:MM; left out");
    end = undefined;
  } else if (end !== undefined && endsBefore(start, end)) {
    here.at("end").drop("end is before start; left out");
    end = undefined;
  }
  return clean({
    type: "calendar_add" as const, title, start, end,
    place: firstText([raw.place, raw.location], 80), note: firstText([raw.note, raw.description], 300),
  });
}
