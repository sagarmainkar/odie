// The tabs block's keyboard (Containers.tsx Tabs): which tab a key moves to.

/**
 * Which tab an arrow key moves to: Right is the next one, Left the one before, wrapping at the ends; Home and End the
 * first and last; any other key stays put.
 *   (0 of 3, "ArrowRight") → 1;  (2 of 3, "ArrowRight") → 0;  (0 of 3, "ArrowLeft") → 2;  (1 of 3, "End") → 2;
 *   (1 of 3, "Enter") → 1
 */
export function tabAfterKey(current: number, count: number, key: string): number {
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return current;
}
