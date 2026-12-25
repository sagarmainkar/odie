import { useRef, useState } from "react";
import { morph } from "../morph";

/** A card that opens to full screen and back. Where the browser can, the card itself grows into the full view and
 * shrinks back into its place (morph.ts); elsewhere the view fades in. `card` goes on the card, `view` on the full
 * view's outer element; `lifted` says the card grew into it, so the view shouldn't fade in as well. */
export function useFullView() {
  const card = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [lifted, setLifted] = useState(false);
  function show() {
    const from = card.current;
    if (from && morph("open", from, () => { setLifted(true); setOpen(true); }, () => view.current)) return;
    setLifted(false);
    setOpen(true);
  }
  function close() {
    const from = view.current;
    if (from && morph("back", from, () => setOpen(false), () => card.current)) return;
    setOpen(false);
  }
  return { card, view, open, lifted, show, close };
}
