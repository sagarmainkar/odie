import { useContext, type ReactNode } from "react";
import { Icon } from "../components/Icon";
import { PrivateReply } from "../privateReply";
import { ChatActions } from "./ChatActions";
import { useDetails } from "./useDetails";
import { InCard } from "./InCard";
import { InlineText } from "./InlineText";
import type { ListItem } from "./parse";
import { avatarColour, initialOf, rowLead } from "./rowAvatar";

/** Rich rows: a rank number or an icon or photo (or, with neither, the title's first letter in a coloured circle), a
 *  title and a line under it, a value on the right (with a small bar before it when the row has one, as hermes-genui's
 *  list draws it). A row with run sends a message when tapped; a row with url opens the page. A row with details has
 *  an ⓘ at its end, beside (never inside) the part that sends or opens, and they open right under the row; a row that
 *  neither sends nor opens opens them on a tap anywhere. */
export function List({ title, ranked, max, items }: { title?: string; ranked: boolean; max?: number; items: ListItem[] }) {
  const inCard = useContext(InCard);
  const frame = inCard ? "my-2" : "surface rounded-tile my-2 overflow-hidden";
  const ceiling = max ?? Math.max(0, ...items.map((item) => item.bar ?? 0));
  return (
    <div className={`${frame} list-block stagger`}>
      {title && <div className={`${inCard ? "" : "px-4"} pt-3 pb-1 text-small font-bold text-muted`}><InlineText text={title} /></div>}
      {items.map((item, i) => <ListRow key={i} item={item} rank={ranked ? i + 1 : null} flush={inCard} ceiling={ceiling} />)}
    </div>
  );
}

/** How full a row's bar is, 0 to 100: (62, 100) → 62;  (150, 100) → 100;  (5, 0) → 0 (no ceiling, no fill) */
export function barPercent(bar: number, ceiling: number): number {
  if (ceiling <= 0) return 0;
  return Math.max(0, Math.min(1, bar / ceiling)) * 100;
}

function ListRow({ item, rank, flush, ceiling }: { item: ListItem; rank: number | null; flush: boolean; ceiling: number }) {
  const { send, busy } = useContext(ChatActions);
  const held = useContext(PrivateReply);  // a private chat's rows go without their web photos
  const details = useDetails({ info: item.info, infoTitle: item.infoTitle, title: item.title, meta: item.subtitle });
  const lead = rowLead(item, rank !== null, held);
  const edge = "border-t border-line first:border-t-0";
  const padding = flush ? "py-3" : "px-4 py-3";
  const tapClass = `w-full flex items-center gap-3 ${padding} text-left`;

  const body = (
    <>
      {rank !== null && (
        <span className="w-7 h-7 shrink-0 rounded-full grid place-items-center bg-ember-tint text-ember-text text-small font-bold tabular-nums">{rank}</span>
      )}
      {lead === "image" && <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-11 h-11 shrink-0 rounded-control object-cover bg-well" />}
      {lead === "icon" && item.icon && (
        <span className="w-9 h-9 shrink-0 rounded-control grid place-items-center bg-ember-tint text-ember-text"><Icon name={item.icon} size={16} /></span>
      )}
      {lead === "initial" && (
        <span className="row-initial w-9 h-9 shrink-0 rounded-full grid place-items-center text-white text-body font-bold" style={{ background: avatarColour(item.title) }} aria-hidden="true">
          {initialOf(item.title)}
        </span>
      )}
      <span className="flex-1 min-w-0">
        <span className="block text-body leading-[20px] font-semibold"><InlineText text={item.title} /></span>
        {item.subtitle && <span className="block text-small leading-[18px] text-muted mt-0.5 line-clamp-2"><InlineText text={item.subtitle} /></span>}
      </span>
      {item.bar !== undefined && (
        <span className="list-bar shrink-0 w-16 h-1.5 rounded-full bg-ember-tint overflow-hidden" aria-hidden="true">
          <span className="block h-full rounded-full bg-accent" style={{ width: `${barPercent(item.bar, ceiling)}%` }} />
        </span>
      )}
      {item.value && <span className="shrink-0 text-ui font-bold tabular-nums whitespace-nowrap"><InlineText text={item.value} /></span>}
      {(item.run || item.url) && <Chevron />}
    </>
  );

  let row: ReactNode;
  if (item.run) {
    const run = item.run;
    row = <button type="button" disabled={busy} onClick={() => send(run)} className={`${tapClass} active:bg-well`}>{body}</button>;
  } else if (item.url) {
    row = <a href={item.url} target="_blank" rel="noreferrer" className={`${tapClass} block-tap active:bg-well`}>{body}</a>;
  } else if (details.has) {
    row = <div className={`${tapClass} cursor-pointer active:bg-well`} onClick={details.open}>{body}</div>;
  } else {
    row = <div className={tapClass}>{body}</div>;
  }
  if (!details.has) return <div className={edge}>{row}</div>;
  // The ⓘ sits beside the row's tap, at the right edge; the row's own right padding moves outside it. The open details
  // sit under the row, inset like the row's own padding, the notch over the ⓘ.
  const markEdge = flush ? "" : "pr-3";
  const peekInset = flush ? "pb-2.5" : "px-3 pb-3";
  return (
    <div className={edge}>
      <div className={`flex items-center [&>:first-child]:flex-1 [&>:first-child]:min-w-0 [&>:first-child]:pr-1 ${markEdge}`}>
        {row}
        {details.mark}
      </div>
      {details.peek && <div className={peekInset}>{details.peek}</div>}
    </div>
  );
}

function Chevron() {
  return <Icon name="next" size={16} className="shrink-0 text-dim" />;
}
