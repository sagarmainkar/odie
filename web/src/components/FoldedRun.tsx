import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";

/** A run of same-kind things (folds.ts) as one quiet line, "8 screenshots ›", that opens on a tap to show them all
 *  (the children) and closes again. A real button, at least 36 px tall, that says whether it is open. */
export function FoldedRun({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1.5" data-fold>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        className="-mx-1.5 flex w-fit max-w-full min-h-9 items-center gap-1 rounded-inner px-1.5 text-left text-small font-semibold text-muted active:bg-well">
        <span className="truncate">{label}</span>
        <span className="flex shrink-0 transition-transform duration-200 motion-reduce:transition-none" style={{ transform: open ? "rotate(90deg)" : "none" }}>
          <Icon name="next" size={12} />
        </span>
      </button>
      {open && children}
    </div>
  );
}
