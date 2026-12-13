// How a timeline block is laid out (Rich.tsx draws it): the day's chip and whether there is a column of times.
import type { Stop } from "./parse";

// Between a day's name and what the day is about: "Day 1 · Fri 21 May", "Saturday: the valley", "Day 2 - hikes".
const DAY_SPLIT = / [·•|–—-] |: /;
// A chip longer than this reads as a sentence in a box, so the whole label is set as plain text instead.
const CHIP_MAX = 18;

/**
 * Splits a group's label into the dark chip and the words beside it: the part before the first separator (" · ",
 * ": ", " – ", " - ") goes in the chip, the rest sits beside it in muted text. A label too long for a chip, with no
 * short part to lift out, has no chip: it is all beside text.
 *   "Day 1 · Fri 21 May"                    -> chip "Day 1", beside "Fri 21 May"
 *   "Monday"                                -> chip "Monday", beside ""
 *   "Saturday: the valley · hikes"          -> chip "Saturday", beside "the valley · hikes"
 *   "Arrival and settling into the cabin"   -> chip "", beside "Arrival and settling into the cabin"
 *   ""                                      -> chip "", beside ""
 */
export function dayChip(label: string): { chip: string; beside: string } {
  const text = label.trim();
  const split = DAY_SPLIT.exec(text);
  const head = split ? text.slice(0, split.index).trim() : text;
  const rest = split ? text.slice(split.index + split[0].length).trim() : "";
  if (head.length > CHIP_MAX) return { chip: "", beside: text };
  return { chip: head, beside: rest };
}

/**
 * Whether the timeline keeps a column for times on the left: yes when any stop in any group has a time, so the rail
 * lines up from day to day; no when none has, so the stops don't sit beside an empty gutter.
 *   [{items: [{time: "09:00", title: "Fushimi Inari"}, {title: "Lunch"}]}] -> true (Lunch's time cell stays empty)
 *   [{items: [{title: "Pack"}, {title: "Leave"}]}]                         -> false
 */
export function hasTimeColumn(groups: { items: Stop[] }[]): boolean {
  return groups.some((g) => g.items.some((s) => !!s.time));
}
