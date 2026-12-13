// The composer's row in Crisp (Chat.tsx): one pill field holding the plus, the text and the mic, then Talk and Send as
// round discs beside it. Anything about the chat that isn't as usual (an effort other than Low) sits on a small row of
// its own just above the field, never inside it, so the field keeps its whole width for typing.
//   effort High → [Effort: High] chip on its own row, then  ( + | Ask Odie anything | mic )  (talk) (send)
//   effort Low  → the chip's row folds away (height and opacity over --dur), the field is unchanged
import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { chipShows, chipText, type Level } from "../thinking";

/** The effort chip on its own row above the field. It stays mounted and folds open or shut, so it arrives and leaves
 *  with height and opacity; shut, it can't be tabbed to or read out (inert). It keeps its last words while it folds
 *  away, so they don't flash to "Effort: Low". A tap opens the six choices. */
export function EffortChipRow({ level, onTap }: { level: Level; onTap: () => void }) {
  const open = chipShows(level);
  // The last level the chip showed: while it folds away to Low it keeps saying that one.
  const [lastShown, setLastShown] = useState(level);
  if (open && lastShown !== level) setLastShown(level);
  let words = chipText(lastShown);
  if (open) words = chipText(level);
  return (
    <div className="think-row" data-open={open} inert={!open}>
      <div>
        <button type="button" onClick={onTap} aria-label={`${words}, change it`} className="think-chip press">
          <Icon name="brain" size={16} /> {words}
        </button>
      </div>
    </div>
  );
}

export function CrispComposerRow({ effort, onEffortTap, plus, field, clear, mic, talk, send }: {
  effort: Level; onEffortTap: () => void;
  plus: ReactNode; field: ReactNode; clear: ReactNode; mic: ReactNode; talk: ReactNode; send: ReactNode;
}) {
  return (
    <>
      <EffortChipRow level={effort} onTap={onEffortTap} />
      <div className="flex items-end gap-2">
        <div className="crisp-field flex-1 min-w-0 flex items-end gap-0.5 p-1">
          {plus}
          {field}
          {clear}
          {mic}
        </div>
        {talk}
        {send}
      </div>
    </>
  );
}
