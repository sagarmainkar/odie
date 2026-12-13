// The photos details start with, as a collage (hermes-genui core/info/Collage.tsx): one large and two small in the
// panel, two side by side in the peek. With more photos than tiles, the last tile shows "+N" over its photo, and a tap
// on it opens the collage out in place into a grid of every photo, with "Fewer photos" under it. Any other tile opens
// its photo large (PhotoLarge.tsx), so Esc closes the photo before the details. A photo that fails to load leaves the
// collage and the next one takes its tile; when none load, the collage goes. In a private chat (one that read a
// signed-in page) the photos wait for a tap, as every web photo there does.
//   5 photos in the panel → tiles 1 (large), 2, 3 with "+2";  in the peek → tiles 1, 2 with "+3";
//   tap "+2" → all 5 in a grid and "Fewer photos";  1 photo → one wide tile
import { useCallback, useContext, useLayoutEffect, useRef, useState } from "react";
import { HeldImages } from "../components/ImageStrip";
import { PrivateReply } from "../privateReply";
import type { Photo } from "./parse";
import { PhotoLarge } from "./PhotoLarge";
import { FOLD_MS, wantsLessMotion } from "../motion";

export function Collage({ photos, compact }: { photos: Photo[]; compact: boolean }) {
  const held = useContext(PrivateReply);
  const [shownHeld, setShownHeld] = useState(!held);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Photo | null>(null);
  const [all, setAll] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  // The tile to hand focus to once the collage opens out or closes up (the "+N" tile's place).
  const focusAt = useRef<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  // Its height before it opened out or closed up, so the change can grow from there (null: nothing to grow from).
  const heightBefore = useRef<number | null>(null);
  useLayoutEffect(() => {
    const at = focusAt.current;
    focusAt.current = null;
    if (at !== null) root.current?.querySelectorAll<HTMLElement>(".collage-tile")[at]?.focus();
    const from = heightBefore.current;
    heightBefore.current = null;
    if (from !== null && root.current) growFrom(root.current, from);
  }, [all]);

  if (!shownHeld) return <HeldImages urls={photos.map((p) => p.url)} onShow={() => setShownHeld(true)} />;
  const shown = photos.filter((p) => !failed.has(p.url));
  if (!shown.length) return null;
  let room = 3;
  if (compact) room = 2;
  const tiles = shown.slice(0, room);
  const more = shown.length - tiles.length;
  const fail = (url: string) => setFailed((before) => new Set(before).add(url));
  const openOut = () => {
    heightBefore.current = root.current?.offsetHeight ?? null;
    focusAt.current = room - 1;
    setAll(true);
  };
  const closeUp = () => {
    heightBefore.current = root.current?.offsetHeight ?? null;
    focusAt.current = room - 1;
    setAll(false);
  };

  /** One tile: "+N" on it opens the collage out; any other tile opens its photo large. */
  const tile = (p: Photo, extra = 0) => {
    const picture = <img src={p.url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => fail(p.url)} />;
    if (extra > 0) {
      return (
        <button key={p.url} type="button" className="collage-tile" onClick={openOut} aria-label={`Show all ${shown.length} photos`} aria-expanded={false}>
          {picture}
          <span className="collage-more" aria-hidden="true">+{extra}</span>
        </button>
      );
    }
    return (
      <button key={p.url} type="button" className="collage-tile" onClick={() => setOpen(p)} aria-label={p.caption ?? "Open photo"}>
        {picture}
        {(p.caption || p.source) && (
          <span className="collage-text" aria-hidden="true">
            {p.caption && <span className="collage-caption">{p.caption}</span>}
            {p.source && <span className="collage-source">{p.source}</span>}
          </span>
        )}
      </button>
    );
  };

  const opened = all && more > 0;
  const classes = ["collage"];
  if (opened) classes.push("collage-all");
  else classes.push(`collage-${tiles.length}`);
  if (compact) classes.push("collage-compact");
  return (
    <div ref={root} className={classes.join(" ")}>
      {opened && shown.map((p) => tile(p))}
      {!opened && tiles.map((p, i) => {
        const isLast = i === tiles.length - 1;
        const extra = isLast ? more : 0;
        return tile(p, extra);
      })}
      {opened && <button type="button" className="collage-fewer" aria-expanded={true} onClick={closeUp}>Fewer photos</button>}
      {open && <PhotoLarge photo={open} onClose={close} />}
    </div>
  );
}

/** The collage grows (or shrinks) from the height it had to the one it has now over --dur, clipped while it moves;
 *  at once where the browser can't animate or he asked for less motion. */
function growFrom(el: HTMLElement, from: number) {
  if (typeof el.animate !== "function" || wantsLessMotion()) return;
  const to = el.offsetHeight;
  if (to === from) return;
  const overflow = el.style.overflow;
  el.style.overflow = "hidden";
  const grow = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: FOLD_MS, easing: "cubic-bezier(0.19, 1, 0.22, 1)" });
  grow.onfinish = () => { el.style.overflow = overflow; };
  grow.oncancel = grow.onfinish;
}
