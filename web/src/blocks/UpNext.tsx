// upnext, drawn as Today's Up next row (components/UpNext.tsx Mini cards): cards you swipe through, each with its
// weekday, the day as a big number, the title and the time or amount; a tap fills the composer with its question. The
// kind is said by a calm icon in a tinted square, as the other blocks draw icons, not by Today's coloured drawings.
// A card with details has an ⓘ in its bottom-right corner (only the ⓘ opens them); they open once after the row, with
// a notch under the card (ItemPeek.tsx), or in the board's panel on a wide board.
import { useContext, type CSSProperties } from "react";
import { kindVars } from "../components/EventArt";
import { Icon, type IconName } from "../components/Icon";
import { dateParts } from "../upnext";
import { ChatActions } from "./ChatActions";
import { InlineText } from "./InlineText";
import { ItemPeek, StripPeeks } from "./ItemPeek";
import type { UpNextItem } from "./parse";
import { useDetails } from "./useDetails";

/** The icon each kind is drawn with, when the item names none of its own. */
const KIND_ICON: Record<string, IconName> = {
  medical: "heart", meeting: "chat", call: "chat", birthday: "star", celebration: "star", travel: "plane", meal: "food",
  fitness: "walk", card: "card", bill: "rupee", insurance: "lock", delivery: "ticket", school: "note", show: "ticket",
  general: "cal",
};

/** A card's icon: the one it names, else its kind's. {kind: "travel"} → "plane";  {kind: "show", icon: "pin"} → "pin" */
export function cardIcon(item: UpNextItem): IconName {
  if (item.icon) return item.icon;
  return KIND_ICON[item.kind] ?? "cal";
}

const STATE_CLASS = { overdue: "text-bad", today: "text-warn-ink", soon: "text-warn-ink" } as const;

export function UpNext({ title, items }: { title?: string; items: UpNextItem[] }) {
  const has = items.some((item) => item.info?.length);
  return (
    <section className="my-2 flex flex-col gap-2" data-block="upnext">
      {title && <div className="text-small font-bold text-muted px-0.5"><InlineText text={title} /></div>}
      <StripPeeks has={has}>
        <div className="stagger flex gap-2.5 overflow-x-auto no-scrollbar snap-x pb-1">
          {items.map((item, i) => <Card key={i} item={item} />)}
        </div>
      </StripPeeks>
    </section>
  );
}

function Card({ item }: { item: UpNextItem }) {
  const { fill } = useContext(ChatActions);
  const meta = item.time ?? item.amount;
  const details = useDetails({ info: item.info, infoTitle: item.infoTitle, title: item.title, meta });
  const d = dateParts(item.date);
  const ask = item.ask ?? `Tell me about ${item.title}`;
  const card = (
    <button type="button" onClick={() => fill(ask)}
      className="kind-card relative snap-start shrink-0 w-[152px] min-h-[150px] rounded-card p-3 text-left border flex flex-col active:scale-[.98] transition-transform"
      style={kindVars(item.kind) as CSSProperties}>
      <span className="flex items-start justify-between">
        <span>
          <span className="block text-caption font-semibold text-muted">{d.short}</span>
          <span className="block text-display-lg leading-none font-extrabold tracking-[-0.04em] tabular-nums">{d.day}</span>
        </span>
        <span className="size-10 shrink-0 rounded-control grid place-items-center bg-ember-tint text-ember-text"><Icon name={cardIcon(item)} size={20} /></span>
      </span>
      <span className="mt-2 text-ui leading-[18px] font-semibold line-clamp-2 min-h-[36px]">{item.title}</span>
      {item.state && item.stateText && (
        <span className={`mt-1 self-start inline-flex items-center gap-1 text-caption font-semibold ${STATE_CLASS[item.state]}`}>
          <i className="size-1.5 rounded-full bg-current" />{item.stateText}
        </span>
      )}
      {meta && <span className="mt-auto pt-1 pr-6 text-caption text-muted truncate tabular-nums">{meta}</span>}
    </button>
  );
  if (!details.has) return card;
  // The ⓘ is a button of its own, so it sits beside the card's button (never inside it), in a cell that takes the card's
  // place in the row; the open details go to the row's one place after it.
  return (
    <>
      <div className="relative shrink-0 snap-start flex">
        {card}
        <span className="absolute right-1.5 bottom-1.5">{details.mark}</span>
      </div>
      <ItemPeek peek={details.peek} />
    </>
  );
}
