// Where a reply is cut into runs for the Crisp style (Chat.tsx): its words go in a bubble, and each drawn piece (a
// board, a chart, a diagram, a photo strip, a drawing) stands between the bubbles as its own full-width card. Glass and
// Newspaper don't cut a reply: they draw it whole, as they always did.
import { howChatShowsFence } from "./blocks/fenceShown";

/** One run of a reply: words ("prose") or one drawn fence ("drawn"). start: where its text begins in the reply, so a
 *  drawn piece keeps the same place it would have in the whole reply (its saved ticks hang off that place). whole:
 *  false for a drawn fence still streaming in (no closing line yet), true otherwise. */
export type ReplyRun = { kind: "prose" | "drawn"; text: string; start: number; whole: boolean };

// A fence's opening line at the very start of a line: three or more backticks or tildes, then its language.
const OPENING = /^(`{3,}|~{3,})[ \t]*([^\s`]*)[^\n]*$/;

/** Whether a fence is drawn as a picture rather than shown as text, by the chat's own rule (fenceShown.ts). A fence
 *  still streaming in counts as drawn: its "drawing…" placeholder is a card too.
 *    ("odie-blocks", '[{"type":"divider"}]') -> true (a board)
 *    ("odie-chart", '{"type":"bar", …')      -> true (still arriving: the placeholder card)
 *    ("python", "print(1)")                  -> false (code stays in the words' bubble)
 *    ("json", '{"a": 1}')                    -> false */
export function isDrawnFence(lang: string, code: string): boolean {
  return howChatShowsFence(lang, code).as !== "code";
}

/** Whether a line closes the fence opened with `opener` ("```" or "~~~~"): the same character, at least as many,
 *  nothing else on the line.
 *    ("```", "```") -> true;  ("```", "````") -> true;  ("````", "```") -> false;  ("```", "``` x") -> false */
function closes(opener: string, line: string): boolean {
  const trimmed = line.trimEnd();
  if (trimmed.length < opener.length) return false;
  return trimmed === opener[0].repeat(trimmed.length);
}

/**
 * Cuts a reply into runs of words and drawn pieces, in order. Only a fence that starts a line (no indent, so not one
 * inside a list) and that the chat draws as a picture makes its own run; code and everything else stay with the
 * words around them. Runs of only blank lines are dropped.
 *   "Two days works.\n\n```odie-blocks\n[…]\n```\n\nShall I book?"
 *     -> [prose "Two days works.", drawn "```odie-blocks…```", prose "Shall I book?"]
 *   "Run this:\n\n```sh\nls\n```"            -> [prose (all of it)]
 *   "```odie-chart\n{\"type\":\"bar\""        -> [drawn (still streaming, no closing line yet)]
 *   ""                                        -> []
 */
export function replyRuns(text: string): ReplyRun[] {
  const runs: ReplyRun[] = [];
  const lines = text.split("\n");
  let proseStart = 0;
  let at = 0;  // where line i starts in the text
  let i = 0;
  const addProse = (end: number) => {
    const piece = text.slice(proseStart, end);
    if (piece.trim()) runs.push({ kind: "prose", text: piece, start: proseStart, whole: true });
  };
  while (i < lines.length) {
    const opening = OPENING.exec(lines[i]);
    if (!opening) {
      at += lines[i].length + 1;
      i += 1;
      continue;
    }
    // Find the closing line; a fence never closed runs to the end of the reply (still streaming in).
    let j = i + 1;
    while (j < lines.length && !closes(opening[1], lines[j])) j += 1;
    const closed = j < lines.length;
    const lastLine = closed ? j : lines.length - 1;
    let end = at;
    for (let k = i; k <= lastLine; k += 1) end += lines[k].length + 1;
    end = Math.min(end, text.length);
    const code = lines.slice(i + 1, closed ? j : lines.length).join("\n");
    if (isDrawnFence(opening[2], code)) {
      addProse(at);
      runs.push({ kind: "drawn", text: text.slice(at, end), start: at, whole: closed });
      proseStart = end;
    }
    at = end;
    i = lastLine + 1;
  }
  addProse(text.length);
  return runs;
}
