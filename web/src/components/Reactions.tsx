// The emoji pieces of the chat: the small smiley under a reply, the row of emoji it opens, and the chip an emoji becomes
// (the user's under Odie's reply, Odie's under the user's message). What a pick does is Chat's (reactions.ts).
import { useState, type ReactNode } from "react";
import { MORE, QUICK } from "../reactions";
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";

export function ReactButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <Tooltip label="React">
      <button type="button" aria-label="React" aria-expanded={open} onClick={onToggle}
        className="w-9 h-9 rounded-full grid place-items-center active:bg-well"><Icon name="smile" size={16} /></button>
    </Tooltip>
  );
}

/** The emoji to pick from: five and a plus, which opens the rest below them. */
export function ReactionBar({ onPick }: { onPick: (emoji: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? [...QUICK, ...MORE] : QUICK;
  return (
    <div role="group" aria-label="Pick an emoji" className="reaction-bar">
      {shown.map((emoji) => <button key={emoji} type="button" aria-label={emoji} onClick={() => onPick(emoji)}>{emoji}</button>)}
      {!all && <button type="button" aria-label="More emoji" className="text-muted" onClick={() => setAll(true)}><Icon name="plus" size={16} /></button>}
    </div>
  );
}

/** An emoji on a message. With onTakeBack (his own) it is a button that takes it off; Odie's is only shown. face: Odie's
 *  small face before it, where it sits beside his, so it's clear whose it is. */
export function ReactionChip({ emoji, from, face, onTakeBack }: { emoji: string; from: string; face?: ReactNode; onTakeBack?: () => void }) {
  if (onTakeBack) return <button type="button" className="reaction-chip" aria-label={`Take back ${emoji}`} onClick={onTakeBack}>{emoji}</button>;
  return <span className="reaction-chip" role="img" aria-label={`${from} reacted ${emoji}`}>{face}{emoji}</span>;
}
