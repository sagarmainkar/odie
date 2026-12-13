// An item's ⓘ and its details (Details.tsx draws them), for any block whose items carry `info`.
//   const details = useDetails({info: stop.info, infoTitle: stop.infoTitle, title: stop.title, meta: "10:00 · Mall Rd"});
//   … {details.has && details.mark} …   (the ⓘ, with the open details attached, wherever the item puts it)
import { AnimatePresence } from "framer-motion";
import { useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { DetailsLayer, InfoMark } from "./Details";
import { DrawBlocks, InDetails } from "./detailsContext";
import type { Block } from "./parse";

export type UseDetails = {
  /** Whether the item has details to show (and so an ⓘ). */
  has: boolean;
  /** The ⓘ, with the open details attached; the item places it where its mark belongs. */
  mark: ReactNode;
  /** Opens or closes the details. */
  toggle: () => void;
};

const NOTHING: UseDetails = { has: false, mark: null, toggle: () => {} };

/** An item's ⓘ and its details. Nothing (no ⓘ) for an item without details, inside details (nothing nests) or outside
 *  a reply. `meta` is a line under the title in the panel: a stop's time and place. */
export function useDetails({ info, infoTitle, title, meta, markClass }: {
  info?: Block[]; infoTitle?: string; title: string; meta?: string; markClass?: string;
}): UseDetails {
  const inDetails = useContext(InDetails);
  const draw = useContext(DrawBlocks);
  const [open, setOpen] = useState(false);
  const markRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  if (!info?.length || inDetails || !draw) return NOTHING;

  const shownTitle = infoTitle ?? title;
  const toggle = () => setOpen((was) => !was);
  const mark = (
    <>
      <InfoMark ref={markRef} title={shownTitle} expanded={open} onToggle={toggle} className={markClass} />
      <AnimatePresence>
        {open && <DetailsLayer key="details" anchor={markRef} title={shownTitle} meta={meta} info={info} onClose={close} />}
      </AnimatePresence>
    </>
  );
  return { has: true, mark, toggle };
}

