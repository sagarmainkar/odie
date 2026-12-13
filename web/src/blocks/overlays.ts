// The stack of layers a board can open over itself, from hermes-genui (core/overlays.ts): an item's details (the panel
// beside its ⓘ, or the peek under it) and, over those, a photo opened large. A key must reach ONE of them: the layer
// opened last. Without a shared stack every layer listens on the window alone and one Escape would close both. Each
// open layer takes the top here; when it answers the key it stops the event; when it closes, the layer under it takes
// the keys back.
//   details open (layer 1), a photo opened large from them (layer 2): Esc → the photo closes; Esc again → the details
let seq = 0;
const stack: number[] = [];

/** A layer opened now takes the top of the stack; keep the id it hands back until it closes. */
export function pushLayer(): number {
  seq += 1;
  stack.push(seq);
  return seq;
}

/** The layer closed: the keys go back to whatever sits under it. */
export function popLayer(id: number): void {
  const at = stack.indexOf(id);
  if (at >= 0) stack.splice(at, 1);
}

/** Whether this layer is the one the keyboard belongs to right now: the one opened last and still open.
 *  layers [1, 2]: isTopLayer(2) → true, isTopLayer(1) → false;  after popLayer(2): isTopLayer(1) → true */
export function isTopLayer(id: number): boolean {
  return stack.length > 0 && stack[stack.length - 1] === id;
}
