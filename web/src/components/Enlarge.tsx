import { motion } from "framer-motion";
import { useRef, useState, type ReactNode } from "react";
import { ToBody } from "./ToBody";
import { IconButton } from "./IconButton";
import { morph } from "../morph";

/** A drawn block (blocks, a chart, a diagram) with an Enlarge button: a tap opens the same block full screen, with
 * bigger type, room to scroll sideways, and pinch-zoom (the page allows it). Pictures and drawings have their own
 * large views. `label` names what opens, for the button. The button sits on a slim row under the block, at its right
 * edge, so it never covers the block's own words (it used to sit on the first block's corner, over a callout's title);
 * the row is left out of a shared picture. Where the browser can, the block lifts from its place to the full screen
 * and closing puts it back (morph.ts); elsewhere the large view fades in and closes at once, as before. */
export function Enlarge({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [lifted, setLifted] = useState(false);  // opened by the lift, so the large view doesn't also fade in
  const block = useRef<HTMLDivElement>(null);
  const large = useRef<HTMLDivElement>(null);
  function openLarge() {
    const from = block.current;
    if (from && morph("open", from, () => { setLifted(true); setOpen(true); }, () => large.current)) return;
    setLifted(false);
    setOpen(true);
  }
  function close() {
    const from = large.current;
    if (from && morph("back", from, () => setOpen(false), () => block.current)) return;
    setOpen(false);
  }
  return (
    <div className="flex flex-col" data-visual={label.toLowerCase()}>
      <div ref={block}>{children}</div>
      <div className="flex justify-end -mt-2 -mr-2" data-share-hide>
        <IconButton icon="enlarge" label={`Open ${label} large`} size={16} onClick={openLarge}
          className="w-9 h-9 rounded-full grid place-items-center text-muted active:bg-well active:text-ink" />
      </div>
      {open && (  /* the portal only while open: a reply rendered to plain HTML (the sample chat) has no document */
        <ToBody>
          <motion.div ref={large} initial={lifted ? false : { opacity: 0 }} animate={{ opacity: 1 }} role="dialog" aria-label={label}
            className="fixed inset-0 z-50 bg-[var(--t-surface-2)] flex flex-col safe-top safe-bottom">
            <div className="flex items-center justify-between px-4 py-2">
              <span className="text-small font-semibold text-muted">{label}</span>
              <IconButton icon="x" label="Close" onClick={close} className="w-9 h-9 rounded-full bg-well text-ink grid place-items-center" />
            </div>
            <div className="enlarged flex-1 overflow-auto px-4 pb-6 [touch-action:pan-x_pan-y_pinch-zoom]">
              <div className="md min-w-full">{children}</div>
            </div>
          </motion.div>
        </ToBody>
      )}
    </div>
  );
}
