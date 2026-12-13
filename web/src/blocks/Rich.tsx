import { useContext } from "react";
import { Icon } from "../components/Icon";
import { PrivateReply } from "../privateReply";
import { ChatActions } from "./ChatActions";
import { ItemPeek, StripPeeks } from "./ItemPeek";
import { useDetails } from "./useDetails";
import type { Day, Step, Stop, TileItem } from "./parse";
import { showsPhoto } from "./tileLook";
import { dayChip, hasTimeColumn } from "./timelineLook";
import { wideColumns } from "./wideColumns";

// Washes under a cover's photo while it loads (or if it fails): the evening sky, tile by tile.
const WASH = [
  "linear-gradient(160deg,#F7A58F 0%,#C77DDE 100%)", "linear-gradient(160deg,#9C8CF2 0%,#5E6FD8 100%)",
  "linear-gradient(160deg,#F6B7A0 0%,#E07FA0 100%)", "linear-gradient(160deg,#FFC98B 0%,#F08A7A 100%)",
  "linear-gradient(160deg,#B7A3F5 0%,#E79BC4 100%)", "linear-gradient(160deg,#8FC6E8 0%,#8C8CF0 100%)",
];

/** Cover cards: a tile with a photo is a cover (the photo, a frosted icon chip, the title and a line over it); a tile
 *  with no photo to show is a compact card (its icon, title and line on a soft surface), so a set of tiles without
 *  pictures never draws as tall empty colour washes. A tap asks (fills the composer) or runs. A tile with details has
 *  an ⓘ in its top-right corner (a cover) or at its end (a compact card); its details open right after it as a
 *  full-width row of the grid (ItemPeek.tsx), so on a phone they open under the tile tapped. */
export function Tiles({ items }: { items: TileItem[] }) {
  const held = useContext(PrivateReply);  // a private chat's tiles go without their web photos
  const anyPhoto = items.some((t) => showsPhoto(t, held));
  // Covers sit two across on a phone; compact cards alone need the width, so one across until the reply is 384px.
  const across = anyPhoto ? "grid-cols-2" : "grid-cols-1 @sm:grid-cols-2";
  return (
    <StripPeeks has={items.some((t) => t.info?.length)} inline>
      <div className={`tiles-grid grid ${across} ${wideColumns(items.length)} items-start gap-2.5 my-2`}>
        {items.map((t, i) => <Tile key={i} tile={t} wash={WASH[i % WASH.length]} held={held} />)}
      </div>
    </StripPeeks>
  );
}

// The ⓘ over a cover's photo: white on a dark frosted dot, so it reads on any picture.
const MARK_ON_PHOTO = "det-mark-photo";

function Tile({ tile, wash, held }: { tile: TileItem; wash: string; held: boolean }) {
  const { send, fill, busy } = useContext(ChatActions);
  const photo = showsPhoto(tile, held);
  const details = useDetails({ info: tile.info, infoTitle: tile.infoTitle, title: tile.title, markClass: photo ? MARK_ON_PHOTO : undefined });
  const act = tile.run ? () => send(tile.run!) : tile.ask ? () => fill(tile.ask!) : undefined;
  const disabled = !act || (!!tile.run && busy);
  if (!photo) {
    const compact = (
      <div className="surface rounded-tile flex items-center min-w-0">
        <button type="button" onClick={act} disabled={disabled}
          className="flex-1 min-w-0 min-h-[60px] flex items-center gap-3 pl-3 pr-2 py-2.5 text-left rounded-tile active:bg-well disabled:active:bg-transparent">
          {tile.icon && <span className="size-9 shrink-0 rounded-control grid place-items-center bg-ember-tint text-ember-text"><Icon name={tile.icon} size={16} /></span>}
          <span className="flex-1 min-w-0">
            <b className="block text-body leading-5 font-bold tracking-[-0.01em]">{tile.title}</b>
            {tile.subtitle && <span className="block text-small leading-4 mt-0.5 text-muted line-clamp-2">{tile.subtitle}</span>}
          </span>
        </button>
        {details.has && <span className="shrink-0 pr-2.5">{details.mark}</span>}
      </div>
    );
    if (!details.has) return compact;
    return <>{compact}<ItemPeek peek={details.peek} /></>;
  }
  const cover = (
    <button type="button" onClick={act} disabled={disabled}
      className="relative w-full aspect-[1/1.08] rounded-card overflow-hidden text-left text-white active:scale-[.98] transition-transform disabled:active:scale-100"
      style={{ background: `center/cover no-repeat url("${tile.image}"), ${wash}` }}>
      <span className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(20,10,30,.62) 100%)" }} />
      {tile.icon && (
        <span className="absolute top-3 left-3 w-10 h-10 rounded-control grid place-items-center bg-white/25 backdrop-blur-md border border-white/35">
          <Icon name={tile.icon} size={20} />
        </span>
      )}
      <span className="absolute left-3.5 right-3 bottom-3">
        <b className="block text-body leading-5 font-bold tracking-[-0.01em] [text-shadow:0_1px_8px_rgba(0,0,0,.25)]">{tile.title}</b>
        {tile.subtitle && <span className="block text-small leading-4 mt-1 text-white/85 line-clamp-2">{tile.subtitle}</span>}
      </span>
    </button>
  );
  if (!details.has) return cover;
  return (
    <>
      <div className="relative min-w-0">
        {cover}
        <span className="absolute top-2 right-2">{details.mark}</span>
      </div>
      <ItemPeek peek={details.peek} />
    </>
  );
}

/** A milestone track: checkpoints done ✓, the rest locked, and how far along "value / goal" is. */
export function Progress({ title, value, goal, unit, steps }: { title: string; value: number; goal: number; unit?: string; steps: Step[] }) {
  const u = unit ? ` ${unit}` : "";
  const nodes = steps.length ? steps : [];
  // Nodes sit evenly along the track; the fill reaches between them in proportion to value.
  const pos = (() => {
    if (!nodes.length) return Math.max(0, Math.min(1, value / goal));
    if (value <= nodes[0].at) return 0;
    for (let k = 1; k < nodes.length; k++) {
      if (value < nodes[k].at) return (k - 1 + (value - nodes[k - 1].at) / (nodes[k].at - nodes[k - 1].at)) / (nodes.length - 1);
    }
    return 1;
  })();
  return (
    <div className="rounded-card px-4 py-3.5 my-2 border border-white/60" style={{ background: "color-mix(in srgb, var(--t-good) 14%, var(--t-surface-2))" }}>
      <div className="flex items-center gap-2">
        <span className="text-good"><Icon name="trophy" size={20} /></span>
        <b className="text-title font-bold tracking-[-0.01em]">{title}</b>
        <span className="ml-auto flex items-center gap-1 text-ui font-semibold tabular-nums text-ink-2">
          <span className="text-good"><Icon name="flame" size={16} /></span>{value.toLocaleString()}/{goal.toLocaleString()}{u}
        </span>
      </div>
      {nodes.length === 0 ? (
        <div className="relative mt-4 mb-1 h-2">
          <div className="absolute inset-0 rounded-full bg-good/20" />
          <div className="absolute inset-y-0 left-0 rounded-full bg-good chart-draw" style={{ width: `${pos * 100}%` }} />
        </div>
      ) : (
        <>
          {/* Each checkpoint gets an equal column: the dot sits at its centre and its label wraps inside it, so long
              names ("Day 3 · Chilapada") never run into the next one. */}
          <div className="relative mt-4 h-6">
            <div className="absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-good/20" style={{ left: `${50 / nodes.length}%`, right: `${50 / nodes.length}%` }} />
            <div className="absolute top-1/2 -translate-y-1/2 h-2 rounded-full bg-good chart-draw"
              style={{ left: `${50 / nodes.length}%`, width: `${((nodes.length - 1) / nodes.length) * 100 * pos}%` }} />
            {nodes.map((n, k) => {
              const done = value >= n.at;
              return (
                <span key={k} className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2" style={{ left: `${((k + 0.5) / nodes.length) * 100}%` }}>
                  <span className={`grid place-items-center w-8 h-6 rounded-full border-2 ${done ? "bg-good border-good text-white" : "bg-surface-2 border-good/30 text-good/70"}`}>
                    <Icon name={done ? "check" : "lock"} size={12} />
                  </span>
                </span>
              );
            })}
          </div>
          <div className="grid mt-2" style={{ gridTemplateColumns: `repeat(${nodes.length}, minmax(0, 1fr))` }}>
            {nodes.map((n, k) => (
              <span key={k} className="px-0.5 text-center text-caption leading-[14px] font-medium text-muted line-clamp-2 [overflow-wrap:anywhere]">{n.label}</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** A streak: the count, a badge, and the week with each day ticked, today marked. */
export function Streak({ count, label, unit, days }: { count: number; label: string; unit: string; days: Day[] }) {
  const one = count === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit;
  return (
    <div className="surface rounded-card my-2 overflow-hidden">
      <div className="flex items-center px-4 pt-3.5 pb-3">
        <div>
          <div className="text-caption font-semibold tracking-[.06em] uppercase text-ember-text">{label}</div>
          <div className="text-[34px] leading-[40px] font-extrabold tracking-[-0.03em] tabular-nums">{count} <span className="capitalize">{one}</span></div>
        </div>
        <span className="ml-auto w-14 h-14 rounded-full grid place-items-center text-white shadow-[0_8px_20px_-8px_rgba(240,150,40,.7)]"
          style={{ background: "radial-gradient(circle at 35% 30%,#FFE08A,#F6A623 55%,#E07B14)" }}>
          <Icon name="star" size={24} />
        </span>
      </div>
      {days.length > 0 && (
        <div className="grid border-t border-line px-2 py-3" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
          {days.map((d, k) => (
            <div key={k} className="flex flex-col items-center gap-1.5">
              <span className={`text-small ${d.today ? "font-bold text-ink" : "text-muted"}`}>{d.label}</span>
              {d.done ? (
                <span className="w-8 h-8 rounded-full grid place-items-center bg-ember-tint text-ember-text"><Icon name="check" size={16} /></span>
              ) : (
                <span className={`w-8 h-8 grid place-items-center text-title tabular-nums ${d.today ? "font-bold text-ink" : "text-dim"}`}>{d.date ?? "·"}</span>
              )}
              <span className={`w-1 h-1 rounded-full ${d.today ? "bg-ink-2" : "bg-transparent"}`} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A plan, day by day, on a soft surface: each day a dark chip with its words beside it; under it the stops, with the
 * time on the left in even digits, the stop's icon in a tinted circle on a thin rail that links one stop to the next,
 * then its title, its place under a pin and its note on a line of its own. */
export function Timeline({ title, groups }: { title?: string; groups: { label: string; items: Stop[] }[] }) {
  const timed = hasTimeColumn(groups);
  const columns = timed ? "grid-cols-[44px_28px_minmax(0,1fr)]" : "grid-cols-[28px_minmax(0,1fr)]";
  return (
    <div className="surface rounded-card px-4 pt-4 pb-1 my-2 flex flex-col gap-1" data-block="timeline">
      {title && <b className="text-title leading-[23px] font-bold tracking-[-0.01em] mb-2">{title}</b>}
      {groups.map((g, gi) => {
        const day = dayChip(g.label);
        return (
          <div key={gi} className="flex flex-col" data-day>
            {(day.chip || day.beside) && (
              <div className="flex items-center gap-2.5 mt-1 mb-3 min-w-0">
                {day.chip && <span className="shrink-0 rounded-inner bg-solid text-on-solid px-2.5 py-[3px] text-small leading-[18px] font-semibold">{day.chip}</span>}
                {day.beside && <span className="min-w-0 text-small leading-[18px] text-muted">{day.beside}</span>}
              </div>
            )}
            {g.items.map((s, k) => (
              <TimelineStop key={k} stop={s} columns={columns} timed={timed} last={k === g.items.length - 1} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** One stop: its time, its icon on the rail, its title (with an ⓘ at the end when it carries details), place and note.
 *  A stop with details opens them on a tap anywhere on it (the ⓘ is the keyboard way in), right under the stop, in line
 *  with its title (outside the stop, so a tap inside the details is never a tap on it). */
function TimelineStop({ stop: s, columns, timed, last }: { stop: Stop; columns: string; timed: boolean; last: boolean }) {
  const meta = [s.time, s.place].filter(Boolean).join(" · ");
  const details = useDetails({ info: s.info, infoTitle: s.infoTitle, title: s.title, meta: meta || undefined });
  let tap: (() => void) | undefined;
  if (details.has) tap = details.open;
  let peekIndent = "ml-[38px]";
  if (timed) peekIndent = "ml-[54px]";
  const stop = (
    <div className={`grid ${columns} gap-x-2.5 ${details.has ? "cursor-pointer" : ""}`} data-stop onClick={tap}>
      {timed && <span className="text-small leading-[18px] font-semibold tabular-nums text-muted pt-[5px]">{s.time ?? ""}</span>}
      <span className="flex flex-col items-center" aria-hidden="true">
        <span className="size-7 shrink-0 rounded-full grid place-items-center bg-ember-tint text-ember-text">
          {s.icon ? <Icon name={s.icon} size={16} /> : <span className="size-1.5 rounded-full bg-current" />}
        </span>
        {!last && <span className="w-px flex-1 mt-1 bg-line-2" data-rail />}
      </span>
      <div className="min-w-0 pt-[3px] pb-4">
        <div className="flex items-start gap-1">
          <div className="flex-1 min-w-0 text-body leading-[21px] font-bold">{s.title}</div>
          {details.has && <span className="shrink-0 -my-px">{details.mark}</span>}
        </div>
        {s.place && <div className="flex items-center gap-1 text-small leading-[18px] text-muted mt-0.5"><Icon name="pin" size={12} />{s.place}</div>}
        {s.note && <div className="text-ui leading-[20px] text-ink-2 mt-0.5">{s.note}</div>}
      </div>
    </div>
  );
  if (!details.peek) return stop;
  return (
    <>
      {stop}
      <div className={`${peekIndent} -mt-2 mb-4`}>{details.peek}</div>
    </>
  );
}
