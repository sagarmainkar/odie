// Details: the small blocks an item carries in `info` (parse/info.ts), opened by a quiet ⓘ on the item, laid out as
// hermes-genui lays them out (core/info: InfoPanel, InfoPeek, InfoContent, InfoMark). One board holds at most one open
// detail (DetailsBoard.tsx); how it opens depends on the board's width:
// - a board 560px or wider: an anchored panel floats beside the ⓘ, over the board, with a notch pointing at it. It is
//   the board root's last child (absolute, in board coordinates, so it scrolls with the board), drawn hidden, measured
//   and placed (placePanel) before paint, placed again after every draw, when something inside the board scrolls and
//   when the window resizes. With no room beside, below or above the ⓘ, the details open inline instead.
// - a narrower board (a phone): an inline peek opens in place under the item, in reading order, a notch pointing up at
//   the ⓘ. Nothing floats, so nothing clips it; the page simply grows.
// Either: focus moves to the title when it opens and back to the ⓘ when it closes; Esc closes one layer at a time (a
// photo opened large first, overlays.ts); the ✕ closes it; a press outside the panel closes the panel.
//
// useDetails.tsx gives an item its ⓘ and its peek; ItemPeek.tsx places a peek after a strip or a grid's row.
import {
  useContext, useEffect, useId, useLayoutEffect, useReducer, useRef, useState,
  type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type Ref, type RefObject,
} from "react";
import { Icon } from "../components/Icon";
import { Collage } from "./Collage";
import { BoardWidth, DetailsBoardContext, type OpenDetails } from "./DetailsBoard";
import { DrawBlocks, InDetails } from "./detailsContext";
import { arrangeDetails, clamp, detailsLabel, panelWidth, placePanel, type Box, type Spot } from "./detailsLayout";
import { InCard } from "./InCard";
import { InlineText } from "./InlineText";
import { isTopLayer, popLayer, pushLayer } from "./overlays";
import type { Block } from "./parse";
import { FOLD_MS, wantsLessMotion } from "../motion";

const MARK = "det-mark";

/** The ⓘ: a quiet 22px circle (a 40px tap target), accent-tinted on hover and filled while its details are open. It
 *  often sits inside an item that acts on a tap (a row that sends, a card that asks), so its own tap and its Enter or
 *  Space never reach the item: only the ⓘ opens details. */
export function InfoMark({ title, expanded, onToggle, className, ref }: {
  title: string; expanded: boolean; onToggle: () => void; className?: string; ref?: Ref<HTMLButtonElement>;
}) {
  const tap = (e: MouseEvent) => {
    e.stopPropagation();
    onToggle();
  };
  // The button turns Enter and Space into its own click; the key itself must not also reach the item.
  const key = (e: ReactKeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") e.stopPropagation();
  };
  const classes = className ? `${MARK} ${className}` : MARK;
  return (
    <button ref={ref} type="button" aria-label={detailsLabel(title)} aria-expanded={expanded}
      onClick={tap} onKeyDown={key} className={classes} data-info-mark>
      <Icon name="info" size={16} />
    </button>
  );
}

/** The board's panel: the open details when they are open as a panel on a wide board, else nothing. */
export function BoardDetailsPanel() {
  const board = useContext(DetailsBoardContext);
  useContext(BoardWidth);  // read only to draw again on every change of the board's width, which places the panel again
  const open = board?.open;
  if (!board?.wide || !open || open.mode !== "panel" || !open.anchor.isConnected) return null;
  // Keyed by the opening, so new details get a fresh panel (focus, scroll, place).
  return <DetailsPanel key={open.opening} open={open} onClose={board.close} onNoRoom={board.showPeek} />;
}

/** The notch stays this far from the panel's corners, clear of the rounding. */
const NOTCH_INSET = 18;

const boxOf = ({ left, top, width, height }: DOMRect): Box => ({ left, top, width, height });

type Placed = Spot & { notch: number };

/** Whether two places are the same, so placing again after a draw settles instead of drawing forever. */
function samePlace(a: Placed, b: Placed): boolean {
  return a.side === b.side && a.left === b.left && a.top === b.top && a.notch === b.notch;
}

/** The anchored panel (a wide board): a non-modal dialog named by its title, beside its ⓘ. */
function DetailsPanel({ open, onClose, onNoRoom }: { open: OpenDetails; onClose: () => void; onNoRoom: (id: string) => void }) {
  const root = useRef<HTMLDivElement | null>(null);
  const title = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  // Where the panel sits, and where along its edge the notch points at the ⓘ; null while it is being measured.
  const [at, setAt] = useState<Placed | null>(null);
  const anchor = useRef(open.anchor);
  anchor.current = open.anchor;

  // After every draw: the board draws again when its width changes or the fence grows, and either can move the ⓘ.
  useLayoutEffect(() => {
    const panel = root.current;
    const board = panel?.parentElement;
    if (!panel || !board || !open.anchor.isConnected) return;
    const a = open.anchor.getBoundingClientRect();
    const b = board.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const view = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const spot = placePanel(boxOf(a), boxOf(b), { width: p.width, height: p.height }, view);
    if (!spot) {
      onNoRoom(open.id);
      return;
    }
    const sideways = spot.side === "right" || spot.side === "left";
    let notch = a.left + a.width / 2 - b.left - spot.left;
    let edge = p.width;
    if (sideways) {
      notch = a.top + a.height / 2 - b.top - spot.top;
      edge = p.height;
    }
    const next = { ...spot, notch: clamp(notch, NOTCH_INSET, edge - NOTCH_INSET) };
    setAt((cur) => {
      if (cur && samePlace(cur, next)) return cur;
      return next;
    });
  });

  // A scroll inside the board (a strip slides its ⓘ along) or a window resize moves the ⓘ without a draw: draw again,
  // so the effect above places the panel afresh. The chat scrolling moves the board and the panel together: left alone.
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const onScroll = (e: Event) => {
      const panel = root.current;
      const board = panel?.parentElement;
      const target = e.target;
      if (!board || !(target instanceof Node)) return;
      if (board.contains(target) && !panel.contains(target)) again();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", again);
    };
  }, []);

  // Focus moves in once the panel shows (a hidden element takes no focus) …
  const shown = at !== null;
  useLayoutEffect(() => {
    if (shown) title.current?.focus({ preventScroll: true });
  }, [shown]);
  // … and back to the ⓘ when it closes, if it was still inside (or nowhere) and the ⓘ is still on the page.
  useLayoutEffect(() => {
    const panel = root.current;
    return () => {
      const mark = anchor.current;
      const focused = document.activeElement;
      const wasInside = focused === null || focused === document.body || !!panel?.contains(focused);
      if (wasInside && mark.isConnected) mark.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const layer = pushLayer();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isTopLayer(layer)) return;  // a photo opened over the panel closes first
      e.stopImmediatePropagation();  // one keypress steps down exactly one layer
      onClose();
    };
    const onPress = (e: PointerEvent) => {
      if (!isTopLayer(layer)) return;  // a press in a layer over the panel belongs to that layer
      const target = e.target as Node | null;
      if (target && (root.current?.contains(target) || anchor.current.contains(target))) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress, true);
      popLayer(layer);
    };
  }, [onClose]);

  const style: CSSProperties & Record<string, string | number> = {
    width: panelWidth(open.info), left: at?.left ?? 0, top: at?.top ?? 0,
  };
  if (at) style["--det-notch"] = `${at.notch}px`;
  else style.visibility = "hidden";
  return (
    <div ref={root} role="dialog" aria-modal="false" aria-labelledby={titleId} data-details data-side={at?.side}
      className="det-panel" style={style}>
      <span className="det-panel-notch" aria-hidden="true" />
      <DetailsContent title={open.title} meta={open.meta} info={open.info} compact={false} onClose={onClose}
        titleId={titleId} titleRef={title} />
    </div>
  );
}

/** The notch keeps this far from the peek's corners, clear of the rounding. */
const NOTCH_MARGIN = 14;

/** The inline peek (a narrow board, or a wide one with no room for the panel): a labelled region in reading order
 *  under the item, with a notch pointing up at the ⓘ. It scrolls itself into view when it opens; its notch follows the
 *  ⓘ (after every draw, when a strip scrolls sideways and when it changes width). Esc closes it when focus is on the
 *  board (or nowhere): Esc in the chat's composer leaves it be. */
export function DetailsPeek({ title, meta, info, onClose, closing = false }: {
  title: string; meta?: string; info: Block[]; onClose: () => void; closing?: boolean;
}) {
  const root = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLDivElement | null>(null);
  const titleId = useId();
  const anchor = useContext(DetailsBoardContext)?.open?.anchor;
  const mark = useRef(anchor);
  mark.current = anchor;
  const place = () => {
    const peek = root.current;
    const at = mark.current;
    if (!peek || !at?.isConnected) return;
    const a = at.getBoundingClientRect();
    const p = peek.getBoundingClientRect();
    const x = a.left + a.width / 2 - (p.left + peek.clientLeft);
    const hi = Math.max(p.width - NOTCH_MARGIN, NOTCH_MARGIN);
    peek.style.setProperty("--det-notch-x", `${Math.round(clamp(x, NOTCH_MARGIN, hi))}px`);
  };
  useLayoutEffect(place);
  useEffect(() => {
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    let watcher: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && root.current) {
      watcher = new ResizeObserver(place);
      watcher.observe(root.current);
    }
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      watcher?.disconnect();
    };
  }, []);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const layer = pushLayer();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !isTopLayer(layer)) return;  // a photo opened over it closes first
      const focused = document.activeElement;
      if (focused && focused !== document.body && !focused.closest(".blocks")) return;
      e.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      popLayer(layer);
    };
  }, []);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    // It unfolds over --dur: scroll it into view once it has its full height.
    const reduced = wantsLessMotion();
    let behavior: ScrollBehavior = "smooth";
    let wait = FOLD_MS;
    if (reduced) {
      behavior = "auto";
      wait = 0;
    }
    const timer = setTimeout(() => root.current?.scrollIntoView?.({ block: "nearest", behavior }), wait);
    return () => clearTimeout(timer);
  }, []);
  // The fold: the peek opens and closes with its height (grid rows 0fr to 1fr, nothing measured) and its opacity.
  return (
    <div className="det-fold" data-closing={closing || undefined}>
      <div>
        <section ref={root} className="det-peek" role="region" aria-label={detailsLabel(title)} data-details>
          <span className="det-peek-notch" aria-hidden="true" />
          <DetailsContent title={title} meta={meta} info={info} compact onClose={onClose} titleId={titleId} titleRef={heading} />
        </section>
      </div>
    </div>
  );
}

/** The inside, the same in the panel and the peek: the title (with the item's time or place under it) and the ✕,
 *  then the blocks as arrangeDetails lays them out: the collage, the body with the facts list where the model put its
 *  table, and the action row. `compact` is the peek: two photos side by side, tighter facts, full-width buttons. Blocks
 *  inside draw flush (as in a section's card) and with no ⓘ of their own. */
function DetailsContent({ title, meta, info, compact, onClose, titleId, titleRef }: {
  title: string; meta?: string; info: Block[]; compact: boolean; onClose: () => void; titleId: string;
  titleRef: RefObject<HTMLDivElement | null>;
}) {
  const draw = useContext(DrawBlocks);
  const { collage, body, facts, factsAt, actions } = arrangeDetails(info);
  const split = factsAt ?? body.length;
  const drawn = (blocks: Block[]) => (draw ? draw(blocks) : null);
  const bodyClass = compact ? "det-body det-compact" : "det-body";
  return (
    <>
      <div className="det-head">
        <div className="flex-1 min-w-0">
          <div id={titleId} ref={titleRef} tabIndex={-1} className="det-title"><InlineText text={title} /></div>
          {meta && <div className="det-meta">{meta}</div>}
        </div>
        <button type="button" onClick={onClose} aria-label="Close details" className="det-close">
          <Icon name="x" size={16} />
        </button>
      </div>
      <div className={bodyClass}>
        <InDetails.Provider value={true}>
          <InCard.Provider value={true}>
            {collage && <Collage photos={collage} compact={compact} />}
            {drawn(body.slice(0, split))}
            {facts && <Facts facts={facts} />}
            {drawn(body.slice(split))}
            {actions.length > 0 && <div className="det-actions">{drawn(actions)}</div>}
          </InCard.Provider>
        </InDetails.Provider>
      </div>
    </>
  );
}

/** A two-column table with blank headers as label and value lines, hairlines between. */
function Facts({ facts }: { facts: [string, string][] }) {
  return (
    <dl className="det-facts">
      {facts.map(([label, value], i) => (
        <div key={i} className="det-fact">
          <dt><InlineText text={label} /></dt>
          <dd><InlineText text={value} /></dd>
        </div>
      ))}
    </dl>
  );
}
