// Step noise folds up: a run of the same kind of thing a reply made (eight screenshots, say) shows as one quiet line
// with a count, which opens on a tap to show every one of them (components/FoldedRun.tsx draws the line).

/** From this many of one kind up, they fold into one line. */
export const FOLD_AT = 3;

/**
 * Whether a run of `count` things of one kind folds into a single line with its count: three or more do; one or two
 * show as they are, since a line saying "2 screenshots" would hide as much as it saves.
 *   8 screenshots -> true ("8 screenshots ›", a tap opens all eight)
 *   2 screenshots -> false (both shown)
 *   1 file        -> false
 */
export function foldsUp(count: number): boolean {
  return count >= FOLD_AT;
}

/**
 * The things grouped by kind, each kind once, in the order its first one came; within a kind, in their own order.
 *   [shot a, file f, shot b, shot c] (kind: screenshot, file, screenshot, screenshot)
 *   -> [{kind: "screenshot", items: [a, b, c]}, {kind: "file", items: [f]}]
 */
export function runsByKind<T>(items: T[], kindOf: (item: T) => string): { kind: string; items: T[] }[] {
  const runs: { kind: string; items: T[] }[] = [];
  for (const item of items) {
    const kind = kindOf(item);
    const run = runs.find((r) => r.kind === kind);
    if (run) run.items.push(item);
    else runs.push({ kind, items: [item] });
  }
  return runs;
}

/** A folded line's words: the count and the kind, made plural past one. Unknown kinds read as "files".
 *    ("screenshot", 8) -> "8 screenshots";  ("screenshot", 1) -> "1 screenshot";  ("", 3) -> "3 files" */
export function countLine(kind: string, count: number): string {
  const word = kind || "file";
  return count === 1 ? `1 ${word}` : `${count} ${word}s`;
}

/**
 * Whether a finished reply's screenshots join its steps line ("26 steps · 8 screenshots", each part opening its own
 * detail) instead of sitting on a line of their own: when the reply is done, it has steps to join, and the
 * screenshots are enough to fold. While it is still being written, the page the browser is on shows large instead.
 *   done, 26 steps, 8 screenshots  -> true
 *   done, 26 steps, 2 screenshots  -> false (the two show as thumbnails)
 *   done, no steps, 8 screenshots  -> false (no line to join: they fold on their own)
 *   still writing, 26 steps, 8     -> false
 */
export function shotsJoinSteps(steps: number, shots: number, writing: boolean): boolean {
  if (writing) return false;
  if (steps === 0) return false;
  return foldsUp(shots);
}
