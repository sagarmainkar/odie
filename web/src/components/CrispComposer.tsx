// The composer's row in Crisp (Chat.tsx): one pill field holding the plus, the text and the mic, then Talk and Send as
// round discs beside it. Anything about the chat that is switched on (Think harder) sits on a small row of its own just
// above the field, never inside it, so the field keeps its whole width for typing.
//   Think harder on  → [Think harder] chip on its own row, then  ( + | Ask Odie anything | mic )  (talk) (send)
//   Think harder off → the chip's row folds away (height and opacity over --dur), the field is unchanged
import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** The Think harder chip on its own row above the field. It stays mounted and folds open or shut, so it arrives and
 *  leaves with height and opacity; shut, it can't be tabbed to or read out (inert). A tap opens the + menu. */
export function ThinkRow({ on, onTap }: { on: boolean; onTap: () => void }) {
  return (
    <div className="think-row" data-open={on} inert={!on}>
      <div>
        <button type="button" onClick={onTap} aria-label="Think harder is on for this chat" className="think-chip press">
          <Icon name="brain" size={16} /> Think harder
        </button>
      </div>
    </div>
  );
}

export function CrispComposerRow({ thinking, onThinkTap, plus, field, clear, mic, talk, send }: {
  thinking: boolean; onThinkTap: () => void;
  plus: ReactNode; field: ReactNode; clear: ReactNode; mic: ReactNode; talk: ReactNode; send: ReactNode;
}) {
  return (
    <>
      <ThinkRow on={thinking} onTap={onThinkTap} />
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
