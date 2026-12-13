// While a reply streams, its newest words fade in (about 120 ms) instead of whole paragraphs. Only the tail is
// touched: each piece of text that arrived in the last FRESH_MS is wrapped in one <span class="fresh">, and older
// text is plain text again, so a long reply never becomes thousands of elements. Each span's animation is given a
// negative delay equal to its age, so when React reuses a span for a different piece (they are keyed by position),
// that piece's fade carries on from where it was instead of restarting or jumping to the end.
import type { Element, ElementContent, Root, Text } from "hast";

/** How long a piece counts as new: its fade lasts this long. */
export const FRESH_MS = 120;

/** A piece of the reply that arrived together: it starts at `at` (a character offset in the reply) and came at `t`. */
export type Piece = { at: number; t: number };

/** The pieces still fading after the reply grew from `before` to `after` characters at time `now`: the new piece
 *  (if it grew) is added, and pieces older than FRESH_MS are dropped (their words are fully shown by then).
 *    [], 0 -> 40 chars at 1000           -> [{at 0, t 1000}]
 *    [{0, 1000}], 40 -> 80 at 1050         -> [{0, 1000}, {40, 1050}]
 *    [{0, 1000}, {40, 1050}], 80 -> 90 at 1130 -> [{40, 1050}, {80, 1130}] (the first is 130ms old: done)
 *    no growth (a re-render), old pieces  -> only the still-young ones */
export function freshPieces(pieces: Piece[], before: number, after: number, now: number): Piece[] {
  const young = pieces.filter((p) => now - p.t < FRESH_MS);
  if (after > before) young.push({ at: before, t: now });
  return young;
}

// Text inside these is prose and may be wrapped. Code, tables' cells drawn by blocks and anything else are left
// alone: a fence's code is read as a string, and a span would break it.
const PROSE = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "em", "a", "blockquote", "del"]);

/** Where a text node is cut into pieces: the pieces' starts that fall inside it, as offsets into its own text.
 *  The node covers characters [start, end) of the reply.
 *    node 100-160, pieces at 40 and 130 -> [{cut 0, piece 40}, {cut 30, piece 130}] (it starts inside the first)
 *    node 0-30, pieces at 40             -> [] (all of it is old)
 *    node 100-160, pieces at 170         -> [] (the piece starts after it) */
export function cutsIn(start: number, end: number, pieces: Piece[]): { cut: number; piece: Piece }[] {
  const cuts: { cut: number; piece: Piece }[] = [];
  pieces.forEach((piece, i) => {
    const next = pieces[i + 1];
    const pieceEnd = next ? next.at : Number.POSITIVE_INFINITY;
    if (pieceEnd <= start || piece.at >= end) return;  // this piece doesn't touch the node
    cuts.push({ cut: Math.max(piece.at - start, 0), piece });
  });
  return cuts;
}

/** A rehype step for one run of the reply that starts at `base` in the whole reply: wraps the young pieces' words in
 *  fading spans. A text node whose words aren't exactly its source (an escape, an entity) is left whole. */
export function rehypeFresh(pieces: Piece[], base: number, now: number) {
  return () => (tree: Root) => {
    if (pieces.length === 0) return;
    visit(tree, false);
  };

  function visit(node: Root | Element, prose: boolean) {
    const out: ElementContent[] = [];
    for (const child of node.children as ElementContent[]) {
      if (child.type === "element") {
        visit(child, PROSE.has(child.tagName) || (prose && child.tagName !== "code"));
        out.push(child);
        continue;
      }
      if (child.type !== "text" || !prose) { out.push(child); continue; }
      out.push(...split(child));
    }
    node.children = out as typeof node.children;
  }

  function split(text: Text): ElementContent[] {
    const pos = text.position;
    if (!pos || pos.start.offset === undefined || pos.end.offset === undefined) return [text];
    const start = base + pos.start.offset;
    const end = base + pos.end.offset;
    if (end - start !== text.value.length) return [text];  // its words differ from its source: leave it whole
    const cuts = cutsIn(start, end, pieces);
    if (cuts.length === 0) return [text];
    const parts: ElementContent[] = [];
    if (cuts[0].cut > 0) parts.push({ type: "text", value: text.value.slice(0, cuts[0].cut) });
    cuts.forEach(({ cut, piece }, i) => {
      const until = i + 1 < cuts.length ? cuts[i + 1].cut : text.value.length;
      const age = Math.round(now - piece.t);
      parts.push({ type: "element", tagName: "span", properties: { className: ["fresh"], style: `animation-delay:-${age}ms` },
        children: [{ type: "text", value: text.value.slice(cut, until) }] });
    });
    return parts;
  }
}
