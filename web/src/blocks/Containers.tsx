// Containers draw blocks that were already drawn: they only arrange them (side by side, in a titled card, in a grid).
import { AnimatePresence, motion } from "framer-motion";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { tabComesFrom } from "../motion";
import { InCard } from "./InCard";
import { InlineText } from "./InlineText";
import { tabAfterKey } from "./tabKeys";
import { wideColumns } from "./wideColumns";

// Kinds that keep their own width in a row (a pill, a link); everything else shares the row's width.
const OWN_WIDTH_KINDS = ["badge", "button", "link"];

/** Side by side, wrapping onto the next line when there's no room (each wide part wants about 140px). A row only
 *  holds small blocks (parse/containers.ts draws a row with a chart or a table as a stack), so its cards end at the
 *  same height. */
export function Row({ kinds, children }: { kinds: string[]; children: ReactNode[] }) {
  return (
    <div className="flex flex-wrap items-stretch gap-2 my-2">
      {children.map((child, i) => {
        const ownWidth = OWN_WIDTH_KINDS.includes(kinds[i]);
        const place = ownWidth ? "flex-none self-center" : "flex-[1_1_140px] min-w-0 [&>*]:h-full";
        return <div key={i} className={`${place} [&>*]:my-0`}>{child}</div>;
      })}
    </div>
  );
}

/** Two columns on a phone; up to four when the block is wide (wideColumns). Each cell keeps its block's own height,
 *  top-aligned, so a short card beside a tall chart stays short instead of stretching into an empty box. */
export function Grid({ children }: { children: ReactNode[] }) {
  return (
    <div className={`grid grid-cols-2 ${wideColumns(children.length)} items-start gap-2 my-2`}>
      {children.map((child, i) => <div key={i} className="min-w-0 [&>*]:my-0">{child}</div>)}
    </div>
  );
}

/** A titled card. collapsed: an accordion that starts closed; tap the title to open it. */
export function Section({ title, collapsed, children }: { title?: string; collapsed: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!collapsed);
  const body = <InCard.Provider value={true}><div className="flex flex-col">{children}</div></InCard.Provider>;

  if (!collapsed) {
    return (
      <div className="surface rounded-card px-4 py-3.5 my-2 section-card">
        {title && <div className="text-title leading-[23px] font-bold tracking-[-0.01em] mb-1"><InlineText text={title} /></div>}
        {body}
      </div>
    );
  }
  return (
    <div className="surface rounded-card px-4 my-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center gap-2 py-3.5 text-left">
        <span className="flex-1 min-w-0 text-body leading-[22px] font-bold tracking-[-0.01em]"><InlineText text={title ?? ""} /></span>
        <motion.svg animate={{ rotate: open ? 90 : 0 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }} className="shrink-0 text-muted"
          width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </motion.svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
            <div className="pb-3.5">{body}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Big blocks side by side (a chart beside a table): one under the other on a phone, two or three across when the
 *  reply is 576px or wider. Each keeps its own height, top-aligned. */
export function Columns({ children }: { children: ReactNode[] }) {
  const across = children.length >= 3 ? "@xl:grid-cols-3" : "@xl:grid-cols-2";
  return (
    <div className={`grid grid-cols-1 ${across} items-start gap-x-3 my-2`}>
      {children.map((child, i) => <div key={i} className="min-w-0">{child}</div>)}
    </div>
  );
}

/** Tabs: a row of labels over one panel; only the picked tab's blocks are drawn. The first tab is picked to begin
 *  with, and a pick isn't saved (a reload starts on the first again). The arrow keys move along the labels. The line
 *  under the picked label slides to the new one over --dur, and the new panel comes in from the side its tab lies on
 *  (motion.ts tabComesFrom). */
export function Tabs({ labels, panel }: { labels: string[]; panel: (i: number) => ReactNode }) {
  const [shown, setShown] = useState<{ picked: number; from: "right" | "left" | null }>({ picked: 0, from: null });
  const picked = shown.picked;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const underline = useRef<HTMLSpanElement | null>(null);
  const placed = useRef(false);
  const base = useId().replace(/[^a-zA-Z0-9]/g, "");
  const pick = (next: number) => setShown((cur) => ({ picked: next, from: tabComesFrom(cur.picked, next) }));
  const onKey = (e: KeyboardEvent) => {
    const next = tabAfterKey(picked, labels.length, e.key);
    if (next === picked) return;
    e.preventDefault();
    pick(next);
    buttons.current[next]?.focus();
  };
  // The underline sits under the picked label: placed before paint, at once the first time, sliding after that.
  useLayoutEffect(() => {
    const line = underline.current;
    const label = buttons.current[picked];
    if (!line || !label) return;
    const place = () => {
      line.style.width = `${label.offsetWidth}px`;
      line.style.transform = `translateX(${label.offsetLeft}px)`;
    };
    if (!placed.current) {
      line.style.transition = "none";
      place();
      void line.offsetWidth;  // the first place is taken without a slide
      line.style.transition = "";
      placed.current = true;
    } else {
      place();
    }
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(place);  // the labels' font arriving changes their widths
    watcher.observe(label);
    return () => watcher.disconnect();
  }, [picked]);
  let comeIn = "";
  if (shown.from === "right") comeIn = "tab-from-right";
  if (shown.from === "left") comeIn = "tab-from-left";
  return (
    <div className="my-2">
      <div role="tablist" onKeyDown={onKey} className="tabs-bar relative flex gap-1 overflow-x-auto no-scrollbar border-b border-line">
        {labels.map((label, i) => {
          const on = i === picked;
          const look = on ? "text-ink" : "text-muted hover:text-ink-2";
          return (
            <button key={i} type="button" role="tab" id={`${base}-tab-${i}`} aria-controls={`${base}-panel`} aria-selected={on}
              tabIndex={on ? 0 : -1} ref={(el) => { buttons.current[i] = el; }} onClick={() => pick(i)}
              className={`shrink-0 h-10 px-3 text-ui font-semibold whitespace-nowrap transition-colors ${look}`}>
              <InlineText text={label} />
            </button>
          );
        })}
        <span ref={underline} className="tab-underline absolute bottom-0 left-0 h-[2px] rounded-full bg-accent" aria-hidden="true" />
      </div>
      <div role="tabpanel" id={`${base}-panel`} aria-labelledby={`${base}-tab-${picked}`} key={picked} className={`pt-1 ${comeIn}`}>
        {panel(picked)}
      </div>
    </div>
  );
}
