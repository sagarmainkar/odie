import { motion } from "framer-motion";
import { useState } from "react";
import { dateParts, relative, sourceText, subline, timeText, type UpItem } from "../upnext";
import { EventArt, KIND_LABEL, kindVars } from "./EventArt";
import { Icon } from "./Icon";
import { SourceBadges } from "./SourceBadges";

const ask = (q: string) => { location.hash = `#chat?q=${encodeURIComponent(q)}`; };

const DONE_LABEL: Record<string, string> = { paid: "Paid", delivered: "Delivered", cancelled: "Cancelled" };

/** The stamp on a card the watch marked done: "Paid" or "Delivered" with a tick, "Cancelled" with a cross. */
function DoneStamp({ done }: { done: string }) {
  const icon = done === "cancelled" ? "x" : "check";
  return <span className={`done-stamp done-${done}`}><Icon name={icon} size={12} />{DONE_LABEL[done] ?? "Done"}</span>;
}

/** Whether a card shows its picture: when it has one, until the picture fails to load. A birthday with Asha's photo
 * -> shown; a card without a photo, or one whose copy is gone from the Mac (a 404) -> the card as it was. */
function usePhoto(src?: string) {
  const [broken, setBroken] = useState(false);
  const shown = Boolean(src) && !broken;
  return { shown, broke: () => setBroken(true) };
}

/** The picture filling a card, and the veil in the kind's colours that keeps the words readable over it. */
function CardPhoto({ src, onError }: { src: string; onError: () => void }) {
  return (
    <>
      <img className="kind-photo" src={src} alt="" aria-hidden="true" decoding="async" onError={onError} />
      <div className="kind-veil" aria-hidden="true" />
    </>
  );
}

/** The next thing coming up, large: its kind's illustration, the title, and a date card with the day as a big number;
 * the photo of who or what it's about behind it all when Photos has one. */
function Hero({ it }: { it: UpItem }) {
  const d = dateParts(it.date);
  const line = subline(it);
  const photo = usePhoto(it.photo);
  const withPhoto = photo.shown ? " has-photo" : "";
  const isDone = it.done ? " is-done" : "";
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      className={`kind-card relative rounded-card p-4 overflow-hidden border${withPhoto}${isDone}`}
      style={kindVars(it.kind) as React.CSSProperties}>
      {photo.shown && it.photo && <CardPhoto src={it.photo} onError={photo.broke} />}
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0 pt-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="chip kind-chip text-ink-2">{KIND_LABEL[it.kind] ?? "Event"}</span>
            {it.done && <DoneStamp done={it.done} />}
            <span className="text-caption text-muted">{sourceText(it)}<SourceBadges badges={it.badges} /></span>
          </div>
          <div className="mt-2.5 text-display leading-[1.08] font-extrabold italic tracking-[-0.02em] text-ink line-clamp-3">{it.title}</div>
          {line && <div className="mt-1.5 text-ui text-ink-2 truncate">{line}</div>}
        </div>
        <div className="shrink-0 -mr-1 -mt-1"><EventArt kind={it.kind} size={112} /></div>
      </div>
      <div className="kind-inner mt-3 rounded-tile backdrop-blur-md border px-4 pt-3 pb-3.5">
        <div className="flex items-center justify-between text-ui font-semibold text-ink-2">
          <span>{d.month}</span><span className="text-muted">{d.weekday}</span>
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="text-[84px] leading-[0.95] font-extrabold tracking-[-0.05em] tabular-nums text-ink">{d.day}</div>
          <div className="text-right pb-2">
            <div className="text-heading font-bold tabular-nums">{timeText(it)}</div>
            <div className="text-small font-semibold text-ember-text">{relative(it)}</div>
          </div>
        </div>
        <button type="button" onClick={() => ask(it.ask)} className="mt-1 pill pill-solid h-10 text-ui shadow-none">
          <Icon name="spark" size={16} /> Ask about it
        </button>
      </div>
    </motion.div>
  );
}

function Mini({ it }: { it: UpItem }) {
  const d = dateParts(it.date);
  const photo = usePhoto(it.photo);
  const withPhoto = photo.shown ? " has-photo" : "";
  const isDone = it.done ? " is-done" : "";
  return (
    <button type="button" onClick={() => ask(it.ask)}
      className={`kind-card relative overflow-hidden snap-start shrink-0 w-[152px] rounded-card p-3 text-left border flex flex-col active:scale-[.98] transition-transform${withPhoto}${isDone}`}
      style={kindVars(it.kind) as React.CSSProperties}>
      {photo.shown && it.photo && <CardPhoto src={it.photo} onError={photo.broke} />}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center text-caption font-semibold text-muted">{d.short}<SourceBadges badges={it.badges} /></div>
          <div className="text-display-lg leading-none font-extrabold tracking-[-0.04em] tabular-nums">{d.day}</div>
        </div>
        <EventArt kind={it.kind} size={54} />
      </div>
      <div className="mt-2 text-ui leading-[18px] font-semibold line-clamp-2 min-h-[36px]">{it.title}</div>
      {it.done ? <div className="mt-1"><DoneStamp done={it.done} /></div>
        : <div className="mt-1 text-caption text-muted truncate">{it.amount != null ? subline(it) : timeText(it)}</div>}
    </button>
  );
}

/** Today: what's coming up in the next two weeks, from the calendar, SMS, mail and tasks: the next one large, the
 *  rest as small cards to swipe through, in every style. (Crisp listed them as plain rows for a day; the owner missed
 *  the cards, 13 Dec 2026.) */
export function UpNext({ items, loading }: { items: UpItem[] | null; loading: boolean }) {
  if (loading && !items) return <div className="h-[300px] rounded-card surface animate-pulse" aria-label="Loading" />;
  if (!items) return null;
  if (items.length === 0) {
    return (
      <div className="rounded-card p-4 flex items-center gap-3 surface">
        <EventArt kind="general" size={64} />
        <div><b className="text-body">Nothing coming up</b><div className="text-small text-muted">Nothing in the next two weeks. Reminders, and events from a connected calendar, show here.</div></div>
      </div>
    );
  }
  const [first, ...rest] = items;
  return (
    <section className="flex flex-col gap-2.5">
      <div className="section-head section-head-small text-small font-bold text-muted px-1.5">Up next</div>
      <Hero it={first} />
      {rest.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto no-scrollbar snap-x -mx-[18px] px-[18px] pb-1">
          {rest.slice(0, 14).map((it) => <Mini key={it.id} it={it} />)}
          <span className="shrink-0 w-1" />
        </div>
      )}
    </section>
  );
}
