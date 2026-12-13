// One event as an .ics file (RFC 5545), built by hand so no dependency is needed, from hermes-genui
// (blocks/calendar_add/ics.ts). Times are floating (no zone), so the calendar app reads them on the reader's own
// clock, which is what "10:00" in a reply means.
import type { CalendarAddBlock } from "./parse/calendar";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const ENCODER = new TextEncoder();

/** A start or end as numbers: "2027-03-12T10:00" → {ms: UTC ms of that wall time, dated: false}; "2027-03-12" → dated. */
function parse(text: string): { ms: number; dated: boolean } {
  const [y, mo, d, h = 0, mi = 0] = text.split(/[-T:]/).map(Number);
  return { ms: Date.UTC(y, mo - 1, d, h, mi), dated: text.length === 10 };
}

/** Wall time as iCalendar writes it: (ms, false) → "20270312T100000";  (ms, true) → "20270312". */
function stamp(ms: number, dated: boolean): string {
  const iso = new Date(ms).toISOString();  // 2027-03-12T10:00:00.000Z
  const day = iso.slice(0, 10).replace(/-/g, "");
  if (dated) return day;
  return `${day}T${iso.slice(11, 19).replace(/:/g, "")}`;
}

/** Text as an iCalendar value: \ , ; and line breaks are escaped. "Keynote, day 1" → "Keynote\, day 1" */
export function escapeText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/,/g, "\\,").replace(/;/g, "\\;").replace(/\r\n|\r|\n/g, "\\n");
}

/** A line cut into lines of at most 75 bytes, each continuation starting with a space (never inside a character). */
function fold(line: string): string {
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = ENCODER.encode(ch).length;
    let room = 75;
    if (parts.length) room = 74;  // a continuation's leading space takes one byte
    if (bytes + size > room) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** The event's end in ms: the given end when it is in the same form as the start and not before it, else an hour
 *  (a timed start) or the start day itself (a date). A date end names the last day, so the file's exclusive DTEND is
 *  the day after it.
 *    10:00, no end → 11:00;  10:00–12:30 → 12:30;  2027-03-12 to 2027-03-14 → 2027-03-15 (exclusive);  2027-03-12 → 2027-03-13 */
function endOf(ev: CalendarAddBlock, start: { ms: number; dated: boolean }): number {
  const given = ev.end ? parse(ev.end) : undefined;
  const usable = given !== undefined && given.dated === start.dated && given.ms >= start.ms;
  if (start.dated) {
    const lastDay = usable ? given.ms : start.ms;
    return lastDay + DAY;
  }
  if (usable) return given.ms;
  return start.ms + HOUR;
}

/**
 * The event as .ics text with CRLF lines. A date-and-time start gives `DTSTART:20270312T100000`, a date
 * `DTSTART;VALUE=DATE:20270312`. `now` stamps the file (UTC); `uid` names the event.
 *   ({title: "Keynote, day 1", start: "2027-03-12T10:00", place: "Hall A"}, now, uid) → …SUMMARY:Keynote\, day 1,
 *   DTSTART:20270312T100000, DTEND:20270312T110000, LOCATION:Hall A…
 */
export function icsFile(ev: CalendarAddBlock, now: Date, uid: string): string {
  const start = parse(ev.start);
  const endMs = endOf(ev, start);
  let key = "";
  if (start.dated) key = ";VALUE=DATE";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Odie//calendar_add//EN", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${now.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`,
    `DTSTART${key}:${stamp(start.ms, start.dated)}`,
    `DTEND${key}:${stamp(endMs, start.dated)}`,
    `SUMMARY:${escapeText(ev.title)}`,
  ];
  if (ev.place) lines.push(`LOCATION:${escapeText(ev.place)}`);
  if (ev.note) lines.push(`DESCRIPTION:${escapeText(ev.note)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** A steady id for an event, so adding it twice replaces it rather than doubling it: title + start → a few hex
 *  characters + "@odie". */
export function eventUid(ev: CalendarAddBlock): string {
  let h = 5381;
  for (const ch of `${ev.title}\n${ev.start}`) h = ((h * 33) ^ ch.codePointAt(0)!) >>> 0;
  return `${h.toString(16)}@odie`;
}

/** The download's name: the title, without characters a file name can't hold. "Keynote, day 1" → "Keynote, day 1.ics" */
export function icsName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim();
  return `${safe || "event"}.ics`;
}

/** The event's time as a line: ("2027-03-12T10:00", "2027-03-12T11:00") → "2027-03-12 10:00–11:00";
 *  ("2027-03-12", "2027-03-14") → "2027-03-12–2027-03-14";  ("2027-03-12", undefined) → "2027-03-12". */
export function whenText({ start, end }: { start: string; end?: string }): string {
  const first = start.replace("T", " ");
  if (!end) return first;
  const sameDay = start.length === 16 && end.length === 16 && start.slice(0, 10) === end.slice(0, 10);
  let last = end.replace("T", " ");
  if (sameDay) last = end.slice(11);
  return `${first}–${last}`;
}
