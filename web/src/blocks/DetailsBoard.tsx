// One board's details, as hermes-genui holds them (core/info/InfoBoard.tsx): which item's details are open (one at a
// time on the whole board) and how wide the board is. Blocks.tsx puts one around every board (one ```odie-blocks
// fence), so each starts with nothing open. Items reach it through useDetails; it adds no DOM of its own (the board's
// one panel, BoardDetailsPanel in Details.tsx, is the board root's last child).
//   a wide board: tap Kempty's ⓘ → open = {id: Kempty's, …, mode: "panel"}; no room beside it → showPeek → mode "peek";
//   tap the ⓘ again → open = null
//   a narrow board (a phone): the same tap → mode "peek"; the board widens past 560px → mode "panel" (placed afresh)
//   Kempty open, tap Sahastradhara's ⓘ → open = Sahastradhara (Kempty closes)
//   a redraw takes Kempty's ⓘ off the page (a tab switched away) → open = null
import {
  createContext, useCallback, useContext, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode,
  type RefObject,
} from "react";
import { detailsMode } from "./detailsLayout";
import type { Block } from "./parse";

/** The details open on a board: whose (`id`), what they hold, the ⓘ they belong to and how they show. `opening`
 *  counts the board's openings, so the panel is drawn afresh for new details only. */
export type OpenDetails = {
  id: string; info: Block[]; title: string; meta?: string; anchor: HTMLElement; mode: "panel" | "peek"; opening: number;
};

/** What an item says about its details: the open details without how they show. */
export type ItemDetails = Omit<OpenDetails, "mode" | "opening">;

export type DetailsBoardValue = {
  /** The board is at least 560px wide (a board not measured yet counts as narrow). */
  wide: boolean;
  open: OpenDetails | null;
  /** Opens these details, closing any others; closes them when they are the ones open. */
  toggle(o: ItemDetails): void;
  close(): void;
  /** Brings the open details up to date with their item (new details, title or ⓘ) when they are the ones open. */
  update(o: ItemDetails): void;
  /** Shows the open details inline when they are the ones open (a panel that found no room falls back to this). */
  showPeek(id: string): void;
  /** Checks again, after this draw, that the open details' ⓘ is still on the page (closing them when it is not). An
   *  item with details asks as it leaves: when only part of the board redraws (a tab switch), the board's own check
   *  would not run. */
  recheck(): void;
};

/** The board an item sits on, or null for a block drawn outside one (a bare component in a test). */
export const DetailsBoardContext = createContext<DetailsBoardValue | null>(null);

/** The board's measured width in px, for the panel alone: it places itself again whenever the width changes. */
export const BoardWidth = createContext(0);

/** The board's details. `boardRef` is the board's root (.blocks), measured for its width. */
export function DetailsBoard({ boardRef, children }: { boardRef: RefObject<HTMLElement | null>; children: ReactNode }) {
  const width = useBoardWidth(boardRef);
  const wide = detailsMode(width) === "panel";
  const [open, setOpen] = useState<OpenDetails | null>(null);
  const openings = useRef(0);
  // A wide board tries the panel first (the panel falls back to showPeek when it finds no room); a narrow one peeks.
  const toggle = useCallback((o: ItemDetails) => {
    openings.current += 1;
    const opening = openings.current;
    const mode = wide ? "panel" : "peek";
    setOpen((cur) => {
      if (cur?.id === o.id) return null;
      return { ...o, mode, opening };
    });
  }, [wide]);
  const close = useCallback(() => setOpen(null), []);
  const update = useCallback((o: ItemDetails) => {
    setOpen((cur) => {
      if (!cur || cur.id !== o.id || sameItem(cur, o)) return cur;
      return { ...o, mode: cur.mode, opening: cur.opening };
    });
  }, []);
  const showPeek = useCallback((id: string) => {
    setOpen((cur) => {
      if (!cur || cur.id !== id || cur.mode === "peek") return cur;
      return { ...cur, mode: "peek" };
    });
  }, []);
  // The board crossed 560px with details open: open them again the new way (a panel is placed afresh) before paint.
  useLayoutEffect(() => {
    const mode = wide ? "panel" : "peek";
    setOpen((cur) => {
      if (!cur || cur.mode === mode) return cur;
      return { ...cur, mode };
    });
  }, [wide]);
  // Open details keep the ⓘ they were opened from; when a redraw takes it off the page, they close. Checked after
  // every draw of the board, and after a recheck (which draws the board again).
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    setOpen((cur) => {
      if (cur && !cur.anchor.isConnected) return null;
      return cur;
    });
  });
  const value = useMemo(() => ({ wide, open, toggle, close, update, showPeek, recheck }),
    [wide, open, toggle, close, update, showPeek]);
  return (
    <DetailsBoardContext.Provider value={value}>
      <BoardWidth.Provider value={width}>{children}</BoardWidth.Provider>
    </DetailsBoardContext.Provider>
  );
}

/** Whether open details already show what their item says now. Details compare by content, so an item that builds
 *  its details afresh on every draw does not redraw the board each time.
 *  the same stop drawn again with equal details → true;  its ⓘ drawn afresh, or a new title → false */
function sameItem(a: ItemDetails, b: ItemDetails): boolean {
  const sameWords = a.id === b.id && a.anchor === b.anchor && a.title === b.title && a.meta === b.meta;
  if (!sameWords) return false;
  return a.info === b.info || JSON.stringify(a.info) === JSON.stringify(b.info);
}

/** The board's width in whole px, measured before the first paint and again whenever it changes; 0 until then. */
function useBoardWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [ref]);
  return width;
}

/** The board's details state, or null outside a board. */
export function useDetailsBoard(): DetailsBoardValue | null {
  return useContext(DetailsBoardContext);
}
