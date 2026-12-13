// Small blocks from hermes-genui, in Odie's look: weather (the temperature large, the sky and the place, today's high
// and tonight's low), person (a round photo or initials, the name and the role), quote (the words in quotes, stars and
// "— author · source") and calendar_add (one event and the button that saves it to a calendar as an .ics file).
import { useContext, useState } from "react";
import { Icon, type IconName } from "../components/Icon";
import { PrivateReply } from "../privateReply";
import { eventUid, icsFile, icsName, whenText } from "./ics";
import { InCard } from "./InCard";
import type { CalendarAddBlock } from "./parse/calendar";

const deg = (v: number) => `${Math.round(v)}°`;

/** The sky's icon: a cloud for cloud, rain, mist and the like, else the sun.
 *  "Light rain" → "icloud";  "Overcast" → "icloud";  "Clear" → "sun";  undefined → "sun" */
export function skyIcon(condition: string | undefined): IconName {
  if (/cloud|rain|drizzle|mist|fog|haze|overcast|snow|storm|shower/i.test(condition ?? "")) return "icloud";
  return "sun";
}

export function Weather({ temp, place, condition, high, low }: { temp: number; place: string; condition?: string; high?: number; low?: number }) {
  const inCard = useContext(InCard);
  const range: string[] = [];
  if (high !== undefined) range.push(`High ${deg(high)}`);
  if (low !== undefined) range.push(`${deg(low)} tonight`);
  let where = place;
  if (condition) where = `${condition} in ${place}`;
  let frame = "surface rounded-card px-4 py-3.5 my-2";
  if (inCard) frame = "rounded-tile bg-well px-3.5 py-3 my-2";
  return (
    <div className={`${frame} flex items-center gap-3`} data-block="weather">
      <span className="size-10 shrink-0 rounded-control grid place-items-center bg-ember-tint text-ember-text"><Icon name={skyIcon(condition)} size={20} /></span>
      <span className="shrink-0 whitespace-nowrap text-display-lg leading-none font-extrabold tracking-[-0.04em] tabular-nums">{deg(temp)}</span>
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className="text-body leading-[20px] font-bold [overflow-wrap:anywhere]">{where}</span>
        {range.length > 0 && <span className="text-small text-ink-2 tabular-nums">{range.join(" · ")}</span>}
      </span>
    </div>
  );
}

/** The letters in a person's round photo's place: the first and last word's first letters, in capitals.
 *  "Ada Lovelace" → "AL";  "Ada King Lovelace" → "AL";  "Cher" → "C" */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = Array.from(words[0] ?? "")[0] ?? "";
  let last = "";
  if (words.length > 1) last = Array.from(words[words.length - 1])[0];
  return (first + last).toLocaleUpperCase();
}

export function Person({ name, role, image, url }: { name: string; role?: string; image?: string; url?: string }) {
  const held = useContext(PrivateReply);  // a private chat's web photos wait: initials instead
  const [failed, setFailed] = useState(false);
  const photo = image && !held && !failed;
  let shownName = <>{name}</>;
  if (url) shownName = <a href={url} target="_blank" rel="noreferrer" className="text-ember-text underline underline-offset-2">{name}</a>;
  return (
    <div className="flex items-center gap-3 min-w-0 my-2" data-block="person">
      <span className="size-10 shrink-0 rounded-full overflow-hidden grid place-items-center bg-ember-tint text-ember-text text-ui font-bold" aria-hidden="true">
        {photo ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="size-full object-cover" /> : initialsOf(name)}
      </span>
      <span className="min-w-0 text-ui leading-[19px]">
        <span className="block font-bold [overflow-wrap:anywhere]">{shownName}</span>
        {role && <span className="block text-ink-2">{role}</span>}
      </span>
    </div>
  );
}

const STARS = 5;

/** A rating as the label says it: 4.5 → "Rated 4.5 of 5";  4.25 → "Rated 4.3 of 5" */
export function ratingLabel(rating: number): string {
  return `Rated ${Math.round(rating * 10) / 10} of ${STARS}`;
}

export function Quote({ text, source, author, rating, url }: { text: string; source: string; author?: string; rating?: number; url?: string }) {
  let from = <>{source}</>;
  if (url) from = <a href={url} target="_blank" rel="noreferrer" className="text-ember-text underline underline-offset-2">{source}</a>;
  let by = <>— {from}</>;
  if (author) by = <>— {author} · {from}</>;
  return (
    <figure className="my-2 pl-3 border-l-[3px] border-ember-tint text-ui leading-[20px]" data-block="quote">
      <blockquote className="m-0 italic text-ink [overflow-wrap:anywhere]">“{text}”</blockquote>
      <figcaption className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted">
        {rating !== undefined && (
          <span className="relative inline-block text-line-2 tracking-[1px] leading-none" role="img" aria-label={ratingLabel(rating)}>
            <span className="absolute inset-y-0 left-0 overflow-hidden whitespace-nowrap text-warn" style={{ width: `${(rating / STARS) * 100}%` }} aria-hidden="true">
              {"★".repeat(STARS)}
            </span>
            <span aria-hidden="true">{"★".repeat(STARS)}</span>
          </span>
        )}
        <span>{by}</span>
      </figcaption>
    </figure>
  );
}

/** One event with a button that saves it as an .ics file, which any calendar app opens. */
export function CalendarAdd(block: CalendarAddBlock) {
  const save = () => {
    const file = icsFile(block, new Date(), eventUid(block));
    const blob = new Blob([file], { type: "text/calendar;charset=utf-8" });
    const link = document.createElement("a");
    const href = URL.createObjectURL(blob);
    link.href = href;
    link.download = icsName(block.title);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  };
  return (
    <div className="my-2 flex flex-col items-start gap-0.5 rounded-tile bg-well px-3.5 py-3 text-ui leading-[19px]" data-block="calendar_add">
      <div className="font-bold text-ink">{block.title}</div>
      <div className="font-semibold text-ember-text tabular-nums">{whenText(block)}</div>
      {block.place && <div className="text-ink-2">{block.place}</div>}
      {block.note && <div className="text-ink-2">{block.note}</div>}
      <button type="button" onClick={save} className="mt-2 pill h-9 text-small shadow-none">
        <Icon name="cal" size={16} /> Add to calendar
      </button>
    </div>
  );
}
