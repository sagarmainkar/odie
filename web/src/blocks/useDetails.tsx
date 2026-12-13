// What an item with details draws, as hermes-genui's useInfo does (core/info/useInfo.tsx): its ⓘ, and the peek it
// places right after itself while its details are open inline (a wide board shows them in its panel instead,
// Details.tsx). One call per item:
//   const details = useDetails({info: stop.info, infoTitle: stop.infoTitle, title: "Kempty Falls", meta: "10:00 · Kempty Rd"});
//   <div>…{details.mark}</div>{details.peek}     (the ⓘ where the item's mark belongs; the peek after the item, never
//                                                inside its tappable part)
// Nothing is drawn (has false, no mark, no peek) for an item without details, for one drawn inside details (nothing
// nests) and outside a board.
import { useContext, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { DetailsPeek, InfoMark } from "./Details";
import { useDetailsBoard } from "./DetailsBoard";
import { DrawBlocks, InDetails } from "./detailsContext";
import type { Block } from "./parse";
import { useFold } from "../motion";

export type UseDetails = {
  /** Whether the item has details to show (and so an ⓘ). */
  has: boolean;
  /** The ⓘ, for the item to place where its mark belongs. */
  mark: ReactNode;
  /** The open details, for the item to place right after itself; null when shut or open as the board's panel. */
  peek: ReactNode;
  /** What tapping the item does when it has no tap of its own: the same as tapping the ⓘ (opens, or closes). */
  open: () => void;
};

const NOTHING: UseDetails = { has: false, mark: null, peek: null, open: () => {} };

/** An item's ⓘ and its details. `meta` is a line under the title in the details: a stop's time and place. `markClass`
 *  restyles the ⓘ (white on a dark dot over a photo). */
export function useDetails({ info, infoTitle, title, meta, markClass }: {
  info?: Block[]; infoTitle?: string; title: string; meta?: string; markClass?: string;
}): UseDetails {
  const inDetails = useContext(InDetails);
  const draw = useContext(DrawBlocks);
  const board = useDetailsBoard();
  const id = useId();
  const markRef = useRef<HTMLButtonElement | null>(null);
  const shownTitle = infoTitle ?? title;
  // While its details are open, the item keeps them current after every draw (a fence still streaming in can change
  // them); details that went away close.
  useLayoutEffect(() => {
    const anchor = markRef.current;
    if (inDetails || !board || !draw || board.open?.id !== id) return;
    if (!info?.length || !anchor) {
      board.close();
      return;
    }
    board.update({ id, info, title: shownTitle, meta, anchor });
  });
  // Leaving the page, the item asks the board to check its open details again (a tab switch redraws only the tabs).
  const recheck = useRef(board?.recheck);
  recheck.current = board?.recheck;
  useLayoutEffect(() => () => recheck.current?.(), []);
  // An inline peek folds shut in place when it closes; when another item's details open instead, it goes at once.
  const openAsPeek = board?.open?.id === id && board.open.mode === "peek";
  const anotherOpen = board?.open != null;
  const fold = useFold(openAsPeek, anotherOpen);
  if (!info?.length || inDetails || !board || !draw) return NOTHING;

  const isOpen = board.open?.id === id;
  const open = () => {
    const anchor = markRef.current;
    if (anchor) board.toggle({ id, info, title: shownTitle, meta, anchor });
  };
  const close = () => {
    board.close();
    markRef.current?.focus({ preventScroll: true });  // the ⓘ sits just above the details: no jump
  };
  let peek: ReactNode = null;
  if (fold !== "shut") peek = <DetailsPeek title={shownTitle} meta={meta} info={info} onClose={close} closing={fold === "closing"} />;
  const mark = <InfoMark ref={markRef} title={shownTitle} expanded={isOpen} onToggle={open} className={markClass} />;
  return { has: true, mark, peek, open };
}
