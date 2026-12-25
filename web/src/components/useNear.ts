import { useEffect, useState, type RefObject } from "react";

/** Whether an element is on the screen or close to it (within `margin` px): a preview is drawn only then, and put away
 * again when it's far, so a long chat full of files stays light. True where the browser can't tell. */
export function useNear(ref: RefObject<HTMLElement | null>, margin = 400): boolean {
  const canTell = typeof IntersectionObserver !== "undefined";
  const [near, setNear] = useState(!canTell);
  useEffect(() => {
    const el = ref.current;
    if (!el || !canTell) return;
    const watcher = new IntersectionObserver((seen) => setNear(seen[seen.length - 1].isIntersecting), { rootMargin: `${margin}px` });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [ref, margin, canTell]);
  return near;
}
