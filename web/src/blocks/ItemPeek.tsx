// Where an item's open details (its peek) go when the item sits in a sideways strip or a grid, not in a list, as
// hermes-genui places them (core/info/ItemPeek.tsx). The peek can't sit inside the item (a tap inside would count as a
// tap on it), so:
//   - a sideways strip (Up next, a photo strip), a kpis row or a calendar card draws its peeks once, in one place
//     after the strip (StripPeeks), and each item hands its peek there (the board opens one at a time, so the strip
//     holds at most one);
//   - an item in a grid that wraps (tiles, a photo grid) draws its peek right after itself (StripPeeks with `inline`,
//     or ItemPeek alone), and the grid's CSS makes it a full-width row after the item's own row, so on a phone the
//     details open under the item tapped, not rows further down.
// The peek (Details.tsx DetailsPeek) points its own notch at the ⓘ, wherever the ⓘ is: nothing here measures.
//   tap the 2nd card's ⓘ in Up next → its ItemPeek hands its peek to the strip → the strip draws it after the row
//   tap the 3rd card's ⓘ → the 2nd hands nothing (cleared), the 3rd hands its own → a fresh peek in the same place
import { createContext, useCallback, useContext, useId, useLayoutEffect, useState, type ReactNode } from "react";

/** How an item inside a strip hands the strip its peek (null: it has none open); null outside a strip. */
type Hand = (owner: string, peek: ReactNode) => void;
const PeekHost = createContext<Hand | null>(null);

/** A strip and, after it, the one place its items' open details go. `has` says whether any item has details; a strip
 *  with none draws exactly what it drew before. `inline`: the items draw their own peeks after themselves (a grid that
 *  wraps), with no place after the strip.
 *    <StripPeeks has>{cards}</StripPeeks>  → the cards, then the open card's details */
export function StripPeeks({ has, inline = false, children }: { has: boolean; inline?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState<{ owner: string; peek: ReactNode } | null>(null);
  // An item clears only its own peek, so one closing never takes away the one that just opened.
  const hand = useCallback<Hand>((owner, peek) => {
    setShown((cur) => {
      if (peek != null) return { owner, peek };
      if (cur?.owner === owner) return null;
      return cur;
    });
  }, []);
  let host: Hand | null = hand;
  if (inline) host = null;
  return (
    <PeekHost.Provider value={host}>
      {children}
      {has && !inline && (
        <div className="det-peeks">
          {shown && <div key={shown.owner} className="det-peek-at">{shown.peek}</div>}
        </div>
      )}
    </PeekHost.Provider>
  );
}

/** `peek` is what useDetails gave the item (null while shut). In a strip it is handed to the strip; elsewhere it is
 *  drawn right here, after the item. */
export function ItemPeek({ peek }: { peek: ReactNode }) {
  const hand = useContext(PeekHost);
  const owner = useId();
  // In a strip: hand the peek over after every draw, and take it back on leaving.
  useLayoutEffect(() => {
    hand?.(owner, peek);
  });
  useLayoutEffect(() => () => hand?.(owner, null), [hand, owner]);
  if (peek == null || hand) return null;
  return <div className="det-peek-at">{peek}</div>;
}
