// Details: the small blocks an item carries in `info` (parse/info.ts), opened by a quiet ⓘ on the item. On a phone they
// rise as a sheet from the bottom; on a wider window they open as a popover beside the ⓘ (detailsLayout.ts places it,
// and opens a sheet instead when no side has room). Either closes on a tap outside it, on Escape and on its ✕. Focus
// moves to its title when it opens and back to the ⓘ when it closes; the sheet keeps Tab inside itself while it is up.
// Both are drawn into the page's body (ToBody), so a card's overflow never clips them; React's context still reaches
// them, so a button inside sends to the chat as any button does.
//
// useDetails.tsx gives an item its ⓘ and these details.
import { motion } from "framer-motion";
import {
  useContext, useEffect, useId, useLayoutEffect, useReducer, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type RefObject,
} from "react";
import { Icon } from "../components/Icon";
import { SafeImage } from "../components/ImageStrip";
import { ToBody } from "../components/ToBody";
import { DrawBlocks, InDetails } from "./detailsContext";
import { arrangeDetails, detailsLabel, detailsLook, placePopover, popoverWidth } from "./detailsLayout";
import { InCard } from "./InCard";
import { InlineText } from "./InlineText";
import type { Block } from "./parse";

const MARK = "size-9 shrink-0 rounded-full grid place-items-center text-muted hover:bg-well active:bg-well aria-expanded:text-ink aria-expanded:bg-well";

/** The ⓘ: a quiet 16px icon on a 36px button. It often sits inside an item that acts on a tap (a row that sends), so
 *  its own tap and its Enter or Space never reach the item. */
export function InfoMark({ title, expanded, onToggle, className, ref }: {
  title: string; expanded: boolean; onToggle: () => void; className?: string; ref: RefObject<HTMLButtonElement | null>;
}) {
  const tap = (e: MouseEvent) => {
    e.stopPropagation();
    onToggle();
  };
  const key = (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") e.stopPropagation();
  };
  return (
    <button ref={ref} type="button" aria-label={detailsLabel(title)} aria-expanded={expanded} aria-haspopup="dialog"
      onClick={tap} onKeyDown={key} className={className ?? MARK} data-info-mark>
      <Icon name="info" size={16} />
    </button>
  );
}

type LayerProps = { anchor: RefObject<HTMLButtonElement | null>; title: string; meta?: string; info: Block[]; onClose: () => void };

/** The open details: a sheet or a popover (detailsLook, by the window's width when they open). A popover with no room
 *  beside, under or over its ⓘ becomes a sheet. Escape closes either; focus goes back to the ⓘ when they close. */
export function DetailsLayer(props: LayerProps) {
  const [look, setLook] = useState(() => detailsLook(window.innerWidth));
  const { anchor, onClose } = props;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Back to the ⓘ when the details close, if focus was in them (or nowhere): never pulls focus from elsewhere.
  useLayoutEffect(() => () => {
    const mark = anchor.current;
    const focused = document.activeElement;
    const wasInside = focused === null || focused === document.body || !!focused.closest("[data-details]");
    if (mark?.isConnected && wasInside) mark.focus({ preventScroll: true });
  }, [anchor]);

  return (
    <ToBody>
      {look === "sheet" ? <Sheet {...props} /> : <Popover {...props} onNoRoom={() => setLook("sheet")} />}
    </ToBody>
  );
}

const EASE = [0.2, 0.8, 0.2, 1] as const;

/** The phone's sheet: a scrim over the page and the details rising from the bottom, at most 85% of the screen tall,
 *  scrolling inside. A tap on the scrim closes it; Tab stays inside it. */
function Sheet({ title, meta, info, onClose }: LayerProps) {
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useLayoutEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const keepTabInside = (e: ReactKeyboardEvent) => {
    if (e.key !== "Tab" || !root.current) return;
    const stops = focusables(root.current);
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <>
      <motion.div className="fixed inset-0 z-[60] bg-black/30" onClick={onClose} aria-hidden="true"
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
      <motion.div ref={root} role="dialog" aria-modal="true" aria-labelledby={titleId} data-details onKeyDown={keepTabInside}
        className="details-sheet fixed inset-x-0 bottom-0 z-[60] max-h-[85dvh] flex flex-col rounded-t-card bg-ground border-t border-line-2"
        initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }} transition={{ duration: 0.28, ease: EASE }}>
        <span className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-2" aria-hidden="true" />
        <DetailsContent title={title} meta={meta} info={info} onClose={onClose} titleId={titleId} titleRef={heading} />
      </motion.div>
    </>
  );
}

/** The popover beside the ⓘ on a wide window: drawn hidden, measured, then placed (placePopover) before it paints. It
 *  follows its ⓘ when the page scrolls or the window changes size, and closes when its ⓘ scrolls out of reach. A press
 *  anywhere outside it and its ⓘ closes it. */
function Popover({ anchor, title, meta, info, onClose, onNoRoom }: LayerProps & { onNoRoom: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [, again] = useReducer((n: number) => n + 1, 0);
  const placedOnce = useRef(false);

  // After every draw (a scroll or a resize asks for one): measured, then placed straight on the element, so it never
  // paints in the wrong spot. The first placing moves focus in.
  useLayoutEffect(() => {
    const mark = anchor.current;
    const panel = root.current;
    if (!mark?.isConnected || !panel) return;
    const view = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const spot = placePopover(mark.getBoundingClientRect(), { width: panel.offsetWidth, height: panel.offsetHeight }, view);
    if (!spot) {
      if (placedOnce.current) onClose();  // its ⓘ scrolled away
      else onNoRoom();  // no room from the start: a sheet instead
      return;
    }
    panel.style.left = `${spot.left}px`;
    panel.style.top = `${spot.top}px`;
    panel.style.visibility = "visible";
    panel.dataset.side = spot.side;
    if (!placedOnce.current) heading.current?.focus({ preventScroll: true });
    placedOnce.current = true;
  });

  useEffect(() => {
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && root.current?.contains(e.target)) return;  // its own content scrolling
      again();
    };
    const onPress = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && (root.current?.contains(target) || anchor.current?.contains(target))) return;
      onClose();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", again);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", again);
      document.removeEventListener("pointerdown", onPress, true);
    };
  }, [anchor, onClose]);

  const width = Math.min(popoverWidth(info), window.innerWidth - 16);
  return (
    <motion.div ref={root} role="dialog" aria-modal="false" aria-labelledby={titleId} data-details
      className="details-pop fixed z-[60] flex flex-col max-h-[min(560px,calc(100dvh-16px))] rounded-tile"
      style={{ width, left: 0, top: 0, visibility: "hidden" }}
      initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.14, ease: EASE }}>
      <DetailsContent title={title} meta={meta} info={info} onClose={onClose} titleId={titleId} titleRef={heading} />
    </motion.div>
  );
}

/** The panel's inside, the same in the sheet and the popover: the title (with the item's time or place under it) and
 *  the ✕, then the blocks as arrangeDetails lays them out: the body, the facts list where the model put its table,
 *  and the action row at the end. Blocks inside draw flush (as in a section's card) and with no ⓘ of their own. */
function DetailsContent({ title, meta, info, onClose, titleId, titleRef }: {
  title: string; meta?: string; info: Block[]; onClose: () => void; titleId: string; titleRef: RefObject<HTMLDivElement | null>;
}) {
  const draw = useContext(DrawBlocks);
  const { body, facts, factsAt, actions } = arrangeDetails(info);
  const split = factsAt ?? body.length;
  const drawn = (blocks: Block[]) => (draw ? draw(blocks) : null);
  return (
    <>
      <div className="flex items-start gap-2 px-4 pt-3 pb-2 shrink-0">
        <div className="flex-1 min-w-0 pt-1.5">
          <div id={titleId} ref={titleRef} tabIndex={-1} className="text-title leading-[23px] font-bold tracking-[-0.01em] outline-none">
            <InlineText text={title} />
          </div>
          {meta && <div className="text-small leading-[18px] text-muted mt-0.5">{meta}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="size-9 shrink-0 rounded-full grid place-items-center text-muted hover:bg-well active:bg-well">
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className="details-body flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 safe-bottom">
        <InDetails.Provider value={true}>
          <InCard.Provider value={true}>
            {drawn(body.slice(0, split))}
            {facts && <Facts facts={facts} />}
            {drawn(body.slice(split))}
            {actions.length > 0 && <div className="flex flex-wrap items-center gap-x-3 [&>*]:my-1.5 mt-1">{drawn(actions)}</div>}
          </InCard.Provider>
        </InDetails.Provider>
      </div>
    </>
  );
}

/** A two-column table with blank headers as label and value lines. */
function Facts({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="my-2 text-ui leading-[20px]">
      {facts.map(([label, value], i) => (
        <div key={i} className="flex gap-3 py-2 border-t border-line first:border-t-0">
          <dt className="w-[38%] shrink-0 text-muted"><InlineText text={label} /></dt>
          <dd className="flex-1 min-w-0 font-semibold"><InlineText text={value} /></dd>
        </div>
      ))}
    </dl>
  );
}

/** A few photos inside details: one wide, then the rest two to a row, each with its caption. Only https links reach
 *  here (parse/info.ts); a private chat's photos wait for a tap (SafeImage). */
export function DetailPhotos({ images }: { images: { url: string; caption?: string }[] }) {
  const [first, ...rest] = images;
  return (
    <div className="my-2 flex flex-col gap-2">
      <Photo url={first.url} caption={first.caption} tall />
      {rest.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {rest.map((p, i) => <Photo key={i} url={p.url} caption={p.caption} />)}
        </div>
      )}
    </div>
  );
}

function Photo({ url, caption, tall = false }: { url: string; caption?: string; tall?: boolean }) {
  const height = tall ? "h-[180px]" : "h-[96px]";
  return (
    <figure className="min-w-0">
      <SafeImage src={url} alt={caption} className={`block w-full ${height} object-cover rounded-control bg-well`} />
      {caption && <figcaption className="text-caption leading-4 text-muted mt-1 truncate">{caption}</figcaption>}
    </figure>
  );
}

/** What Tab can reach inside `root`, in order. */
function focusables(root: HTMLElement): HTMLElement[] {
  const found = root.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex='-1'])");
  return Array.from(found);
}
